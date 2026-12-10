#!/usr/bin/env python3
"""Check the journal sample against a downloaded IMDb AKAs snapshot and Wikidata entities."""

import argparse
import csv
import gzip
import json
import re
import unicodedata
from collections import Counter, defaultdict
from pathlib import Path

from build_corpus import LATIN_RE, alias_key, has_cjk

ROOT = Path(__file__).resolve().parents[1]
MARKETS = {"en": ("US", "GB", "CA", "AU", "NZ"), "hk": ("HK",), "tw": ("TW",)}
FIELDS = {"en": "source_text", "hk": "hk_title", "tw": "tw_title"}


def normalize(title):
    return "".join(character for character in unicodedata.normalize("NFKC", title).casefold()
                   if character.isalnum())


def comparison(expected, observed):
    if expected == observed:
        return "exact"
    if normalize(expected) == normalize(observed):
        return "variant"
    return "different"


def snapshot_aliases(snapshot, ids):
    matches = defaultdict(list)
    with gzip.open(snapshot, "rt", encoding="utf-8", newline="") as handle:
        rows = csv.reader(handle, delimiter="\t", quoting=csv.QUOTE_NONE)
        header = next(rows)
        id_column = header.index("titleId")
        for fields in rows:
            if len(fields) == len(header) and fields[id_column] in ids:
                matches[fields[id_column]].append(dict(zip(header, fields)))
    return matches


def official_matches(market_data, market, expected):
    record = market_data.get(f"{market}_official")
    if not record:
        return []
    name = "TFAI" if market == "tw" else "Hong Kong Film Development Council"
    return [{
        "source": name, "title": record["source_title"], "url": record["source_url"],
        "context": record["release_date"] or record["source_reference"],
        "relation": comparison(expected, record["source_title"]),
    }]


def wikidata_matches(wikidata, market, expected):
    if not wikidata:
        return []
    language = "en" if market == "en" else f"zh-{market}"
    label = wikidata.get("labels", {}).get(language, {}).get("value")
    if not label:
        return []
    return [{
        "source": "Wikidata", "title": label,
        "url": f"https://www.wikidata.org/w/index.php?oldid={wikidata['lastrevid']}",
        "context": f"{wikidata['id']} · {language}",
        "relation": comparison(expected, label),
    }]


def imdb_matches(rows, market, expected, film_id):
    candidates = [row for row in rows if row["region"] in MARKETS[market] and (
        (row["language"] in {"en", r"\N"} and LATIN_RE.search(row["title"]))
        if market == "en" else has_cjk(row["title"])
    )]
    candidates.sort(key=alias_key)
    # Prefer direct evidence of the stored title. Retain the top-ranked alias
    # as additional evidence if current AKA ordering would choose another title.
    ranked = candidates[:1]
    ranked.extend(row for row in candidates
                  if comparison(expected, row["title"]) != "different" and row not in ranked)
    evidence = []
    seen = set()
    for row in ranked:
        key = row["title"], row["region"], row["types"], row["attributes"]
        if key in seen:
            continue
        seen.add(key)
        context = [row["region"], f"AKA {row['ordering']}"]
        context.extend(row[field] for field in ("types", "attributes") if row[field] != r"\N")
        evidence.append({
            "source": "IMDb AKAs", "title": row["title"],
            "url": f"https://www.imdb.com/title/{film_id}/releaseinfo/",
            "context": " · ".join(context), "relation": comparison(expected, row["title"]),
        })
    return evidence


def verdict(evidence):
    ranks = ("exact", "variant", "different")
    observed = {item["relation"] for item in evidence}
    return next((rank for rank in ranks if rank in observed), "unresolved")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("sample", type=Path, help="Journal sample in fixed display order")
    parser.add_argument("akas", type=Path)
    parser.add_argument("wikidata_dir", type=Path)
    parser.add_argument("snapshot", help="Date of the downloaded IMDb snapshot")
    parser.add_argument("--output", type=Path, default=ROOT / "data" / "journal-title-audit.json")
    args = parser.parse_args()
    sample = json.loads(args.sample.read_text())
    assert len(sample) == 50 and len({film["imdb_id"] for film in sample}) == 50
    aliases = snapshot_aliases(args.akas, {film["imdb_id"] for film in sample})
    official = json.loads((ROOT / "data" / "market-evidence.json").read_text())
    supplemental = defaultdict(list)
    with (ROOT / "data" / "journal-release-sources.csv").open(encoding="utf-8", newline="") as stream:
        for row in csv.DictReader(stream):
            supplemental[(row.pop("imdb_id"), row.pop("market"))].append(row)

    checks = []
    for index, film in enumerate(sample, 1):
        imdb_id = film["imdb_id"]
        qid = re.search(r"Wikidata (Q\d+)", film["source"])
        entity_path = args.wikidata_dir / f"{qid[1]}.json" if qid else None
        wikidata = json.loads(entity_path.read_text()) if entity_path and entity_path.exists() else None
        if wikidata:
            linked_ids = {row["mainsnak"].get("datavalue", {}).get("value")
                          for row in wikidata["claims"].get("P345", [])}
            assert imdb_id in linked_ids, (imdb_id, wikidata["id"])
        row = {"order": index, "imdb_id": imdb_id, "titles": {}}
        for market, field in FIELDS.items():
            expected = film[field]
            evidence = imdb_matches(aliases[imdb_id], market, expected, imdb_id)
            evidence += wikidata_matches(wikidata, market, expected)
            evidence += official_matches(official.get(imdb_id, {}), market, expected)
            release_sources = []
            preferred_difference = False
            for release in supplemental[(imdb_id, market)]:
                source = release.copy()
                preferred = source.pop("preferred_release") == "yes"
                source["relation"] = comparison(expected, source["title"])
                preferred_difference |= preferred and source["relation"] == "different"
                release_sources.append(source)
            all_evidence = release_sources + evidence
            status = "different" if preferred_difference else verdict(all_evidence)
            row["titles"][market] = {
                "corpus_title": expected, "status": status, "evidence": all_evidence
            }

        checks.append(row)
    data = {"imdb_snapshot": args.snapshot, "seed": 20261205, "films": checks}
    args.output.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n")
    print(dict(Counter(check["status"] for film in checks for check in film["titles"].values())))


if __name__ == "__main__":
    main()
