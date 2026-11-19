#!/usr/bin/env python3
"""Build a reproducible English/zh-HK/zh-TW horror-title corpus from IMDb TSVs.

The IMDb public datasets are fact tables released for personal, non-commercial
use: https://developer.imdb.com/non-commercial-datasets/

The script streams the two gzip files, so the full tables are never loaded into
memory. A fixed seed selects 500 films from the documented candidate pool.
"""

from __future__ import annotations

import argparse
import csv
import gzip
import io
import json
import random
import re
import sys
import unicodedata
import urllib.request
from collections import defaultdict
from datetime import date
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
CACHE = Path("/private/tmp/horror-title-atlas")
DATA = ROOT / "data"
SEED = 20261119
SAMPLE_SIZE = 500
RETRIEVED = date.today().isoformat()

BASICS_URL = "https://datasets.imdbws.com/title.basics.tsv.gz"
AKAS_URL = "https://datasets.imdbws.com/title.akas.tsv.gz"
USER_AGENT = "HorrorTitleAtlas/1.0 (course corpus project)"

CJK_RE = re.compile(r"[\u3400-\u9fff]")
LATIN_RE = re.compile(r"[A-Za-z]")
HORROR_CUES = (
    "恐怖",
    "驚嚇",
    "惊吓",
    "驚悚",
    "惊悚",
    "驚",
    "惊",
    "恐",
    "悚",
    "鬼",
    "靈",
    "灵",
    "魔",
    "妖",
    "咒",
    "陰",
    "阴",
    "屍",
    "尸",
    "血",
    "殺",
    "杀",
    "亡",
    "骸",
    "凶",
    "厄",
    "噬",
    "怨",
    "邪",
    "魂",
    "魅",
    "怪",
    "異",
    "异",
)


def download(url: str, target: Path) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    if target.exists() and target.stat().st_size > 10_000_000:
        return
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    tmp = target.with_suffix(".part")
    print(f"Downloading {url}", file=sys.stderr)
    with urllib.request.urlopen(request, timeout=180) as response, tmp.open("wb") as out:
        while chunk := response.read(1024 * 1024):
            out.write(chunk)
    tmp.replace(target)


def rows_from_gzip(path: Path):
    with gzip.open(path, "rt", encoding="utf-8", newline="") as handle:
        yield from csv.DictReader(handle, delimiter="\t", quoting=csv.QUOTE_NONE)


def has_cjk(value: str) -> bool:
    return bool(CJK_RE.search(value or ""))


def normalized_title(value: str) -> str:
    value = unicodedata.normalize("NFKC", value or "").casefold()
    return "".join(ch for ch in value if ch.isalnum())


def longest_common_cjk_run(left: str, right: str) -> int:
    """Return the longest shared contiguous CJK substring, for rule logging."""
    a = "".join(ch if CJK_RE.match(ch) else "|" for ch in left)
    b = "".join(ch if CJK_RE.match(ch) else "|" for ch in right)
    best = 0
    previous = [0] * (len(b) + 1)
    for ch in a:
        current = [0] * (len(b) + 1)
        for index, other in enumerate(b, start=1):
            if ch == other and ch != "|":
                current[index] = previous[index - 1] + 1
                best = max(best, current[index])
        previous = current
    return best


def classify(hk: str, tw: str) -> str:
    if normalized_title(hk) == normalized_title(tw):
        return "equivalence"
    hk_horror = any(cue in hk for cue in HORROR_CUES)
    tw_horror = any(cue in tw for cue in HORROR_CUES)
    if hk_horror != tw_horror:
        return "domestication"
    if longest_common_cjk_run(hk, tw) >= 2:
        return "calque"
    return "adaptation"


def cue_hits(value: str) -> list[str]:
    return [cue for cue in HORROR_CUES if cue in value]


def alias_key(row: dict[str, str]) -> tuple:
    types = row["types"].split(",") if row["types"] != r"\N" else []
    type_rank = 0 if "imdbDisplay" in types else 1 if "original" in types else 2
    ordering = int(row["ordering"]) if row["ordering"].isdigit() else 999_999
    return type_rank, ordering, row["title"].casefold()


def choose_alias(aliases: list[dict[str, str]]) -> dict[str, str]:
    return min(aliases, key=alias_key)


def build(force_download: bool = False) -> None:
    cache_basics = CACHE / "title.basics.tsv.gz"
    cache_akas = CACHE / "title.akas.tsv.gz"
    if force_download:
        cache_basics.unlink(missing_ok=True)
        cache_akas.unlink(missing_ok=True)
    download(BASICS_URL, cache_basics)
    download(AKAS_URL, cache_akas)

    films: dict[str, dict[str, str]] = {}
    scanned = 0
    for row in rows_from_gzip(cache_basics):
        scanned += 1
        genres = row["genres"].split(",") if row["genres"] != r"\N" else []
        if (
            row["titleType"] in {"movie", "tvMovie", "short"}
            and row["isAdult"] == "0"
            and "Horror" in genres
            and row["startYear"] != r"\N"
        ):
            films[row["tconst"]] = {
                "imdb_id": row["tconst"],
                "original_title": row["originalTitle"],
                "year": row["startYear"],
                "runtime": row["runtimeMinutes"],
                "title_type": row["titleType"],
            }
    print(f"Basics rows scanned: {scanned}; horror films: {len(films)}", file=sys.stderr)

    candidates: dict[str, dict[str, list[dict[str, str]]]] = defaultdict(
        lambda: {"en": [], "hk": [], "tw": []}
    )
    akas_scanned = 0
    for row in rows_from_gzip(cache_akas):
        akas_scanned += 1
        film_id = row["titleId"]
        if film_id not in films:
            continue
        region = row["region"]
        language = row["language"]
        if (
            region in {"US", "GB", "CA", "AU", "NZ"}
            and language in {"en", r"\N"}
            and LATIN_RE.search(row["title"])
        ):
            candidates[film_id]["en"].append(row)
        elif region == "HK" and has_cjk(row["title"]):
            candidates[film_id]["hk"].append(row)
        elif region == "TW" and has_cjk(row["title"]):
            candidates[film_id]["tw"].append(row)
    print(f"Akas rows scanned: {akas_scanned}; films with aliases: {len(candidates)}", file=sys.stderr)

    wikidata_origins: dict[str, dict[str, str]] = {}
    wikidata_path = DATA / "wikidata_candidates.json"
    if wikidata_path.exists():
        wiki_rows = json.loads(wikidata_path.read_text(encoding="utf-8"))
        wiki_by_id: dict[str, dict[str, str]] = {}
        for row in wiki_rows:
            film_id = row.get("imdb")
            if not film_id:
                continue
            previous = wiki_by_id.get(film_id)
            if previous is None or int(row.get("year", 9999)) < int(
                previous.get("year", "9999")
            ):
                wiki_by_id[film_id] = row
        for film_id, row in wiki_by_id.items():
            if film_id not in films:
                films[film_id] = {
                    "imdb_id": film_id,
                    "original_title": row["en"],
                    "year": row.get("year", r"\N"),
                    "runtime": r"\N",
                    "title_type": "film",
                }
            for region, language in (("en", "en"), ("hk", "zh-hk"), ("tw", "zh-tw")):
                bucket = candidates[film_id][region]
                if not bucket:
                    bucket.append(
                        {
                            "titleId": film_id,
                            "ordering": "999999",
                            "title": row[region],
                            "region": "WD",
                            "language": language,
                            "types": "wikidata",
                            "attributes": r"\N",
                            "isOriginalTitle": "0",
                        }
                    )
            wikidata_origins[film_id] = {
                "qid": row["film"].rsplit("/", 1)[-1],
                "url": row["film"],
            }
        print(f"Wikidata supplement: {len(wiki_by_id)} matched films", file=sys.stderr)

    eligible = [
        film_id
        for film_id in films
        if all(candidates[film_id][region] for region in ("en", "hk", "tw"))
    ]
    eligible.sort()
    if len(eligible) < SAMPLE_SIZE:
        raise SystemExit(
            f"Only {len(eligible)} films have all three regional titles; "
            f"{SAMPLE_SIZE} are required."
        )

    sampled = random.Random(SEED).sample(eligible, SAMPLE_SIZE)
    records = []
    for index, film_id in enumerate(sorted(sampled), start=1):
        film = films[film_id]
        en = choose_alias(candidates[film_id]["en"])
        hk = choose_alias(candidates[film_id]["hk"])
        tw = choose_alias(candidates[film_id]["tw"])
        category = classify(hk["title"], tw["title"])
        provenance = (
            f"IMDb {film_id}; Wikidata {wikidata_origins[film_id]['qid']}"
            if film_id in wikidata_origins
            else f"IMDb {film_id}"
        )
        records.append(
            {
                "id": index,
                "imdb_id": film_id,
                "source_text": en["title"],
                "target_text": f"HK「{hk['title']}」／TW「{tw['title']}」",
                "source": (
                    f"{provenance}; 2026-11-18 snapshot; sampled {RETRIEVED}, "
                    f"seed {SEED}; https://www.imdb.com/title/{film_id}/"
                ),
                "category": category,
                "human_checked": "no",
                "unit": "film title",
                "key_term": en["title"],
                "hk_title": hk["title"],
                "tw_title": tw["title"],
                "year": int(film["year"]),
                "runtime": None if film["runtime"] == r"\N" else int(film["runtime"]),
                "original_title": film["original_title"],
                "title_type": film["title_type"],
                "shared_run": longest_common_cjk_run(hk["title"], tw["title"]),
                "hk_horror_cue": bool(cue_hits(hk["title"])),
                "tw_horror_cue": bool(cue_hits(tw["title"])),
                "hk_cue_terms": ",".join(cue_hits(hk["title"])),
                "tw_cue_terms": ",".join(cue_hits(tw["title"])),
                "hk_length": len(normalized_title(hk["title"])),
                "tw_length": len(normalized_title(tw["title"])),
                "length_gap": len(normalized_title(hk["title"]))
                - len(normalized_title(tw["title"])),
                "notes": "Machine-generated from IMDb regional aliases; human verification pending.",
            }
        )

    DATA.mkdir(parents=True, exist_ok=True)
    json_path = DATA / "corpus.json"
    csv_path = DATA / "corpus.csv"
    json_path.write_text(
        json.dumps(records, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    fields = list(records[0])
    with csv_path.open("w", encoding="utf-8-sig", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=fields)
        writer.writeheader()
        writer.writerows(records)

    metadata = {
        "source": "IMDb public non-commercial datasets; Wikidata supplement",
        "source_url": "https://datasets.imdbws.com/",
        "licence_url": "https://developer.imdb.com/non-commercial-datasets/",
        "secondary_source_url": "https://www.wikidata.org/",
        "secondary_licence_url": "https://www.wikidata.org/wiki/Wikidata:Licensing",
        "snapshot_date": "2026-11-18",
        "retrieved_date": RETRIEVED,
        "seed": SEED,
        "candidate_pool": len(eligible),
        "sample_size": len(records),
        "inclusion_filters": [
            "titleType=movie, tvMovie, or short",
            "genres contains Horror",
            "isAdult=0",
            "English release alias from US, GB, CA, AU, or NZ",
            "zh-HK alias containing Han characters",
            "zh-TW alias containing Han characters",
            "one highest-priority alias per film and region",
        ],
        "alias_rule": "Prefer imdbDisplay; then lowest ordering; then title alphabetically.",
        "category_scheme": {
            "equivalence": "Vinay & Darbelnet / Toury",
            "calque": "Vinay & Darbelnet",
            "domestication": "Venuti / Nord",
            "adaptation": "Vinay & Darbelnet / Chesterman",
        },
        "rejected": {
            "horror_films_without_complete_triplet": len(films) - len(eligible),
            "wikidata_supplement_films": len(wikidata_origins),
        },
    }
    (DATA / "metadata.json").write_text(
        json.dumps(metadata, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    print(json.dumps(metadata, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--force-download", action="store_true")
    args = parser.parse_args()
    build(force_download=args.force_download)
