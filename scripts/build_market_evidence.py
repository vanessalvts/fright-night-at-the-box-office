#!/usr/bin/env python3
"""Join checked territorial figures and draft film annotations by IMDb ID."""

import csv
import json
import unicodedata
from pathlib import Path

SITE = Path(__file__).resolve().parents[1]
DATA = SITE / "data"
MANUAL_REVIEW = SITE.with_name(f"{SITE.name}-review") / "domestication-pilot.csv"
STRATEGIES = {"literal", "borrowing", "explicitation", "transcreation", "domestication"}
MARKETS = ("hk", "tw")
SUBGENRES = {
    "Supernatural / paranormal", "Psychological", "Slasher", "Body horror",
    "Monster / creature feature", "Sci-fi horror", "Folk horror", "Found footage",
    "Splatter / gore", "Comedy horror", "Thriller", "Mystery", "Dark fantasy",
}


def normalize_title(title):
    return "".join(char for char in unicodedata.normalize("NFKC", title).casefold() if char.isalnum())



def read_csv(name):
    with (DATA / name).open(encoding="utf-8", newline="") as stream:
        return list(csv.DictReader(stream))


def main():
    corpus = json.loads((DATA / "corpus.json").read_text())
    records = {row["imdb_id"]: {} for row in corpus}
    for row in read_csv("market-evidence.csv"):
        if row["imdb_id"] not in records:
            continue
        record = records[row["imdb_id"]]
        assert "hk_strategy" not in record, f"Duplicate draft code for {row['imdb_id']}"

        for region in MARKETS:
            key = f"{region}_strategy"
            assert row[key] in STRATEGIES
            record[key] = row[key]

    for film in corpus:
        record = records[film["imdb_id"]]
        if film.get("strategy_review_pending") == "yes" and not record:
            record.update({f"{market}_strategy": "uncoded" for market in MARKETS})
        assert all(f"{market}_strategy" in record for market in MARKETS)
        if normalize_title(film["hk_title"]) == normalize_title(film["tw_title"]):
            assert record["hk_strategy"] == record["tw_strategy"], film["imdb_id"]

    films_by_id = {film["imdb_id"]: film for film in corpus}
    for review in read_csv(MANUAL_REVIEW):
        film_id, market = review["imdb_id"], review["market"]
        assert market in MARKETS and review["review_scope"] == "strategy"
        assert review["human_checked"] == "yes"
        assert films_by_id[film_id][f"{market}_title"] == review["chinese_title"]
        assert records[film_id][f"{market}_strategy"] == review["strategy_after"]
        key = f"{market}_strategy_human_checked"
        assert key not in records[film_id], (film_id, market)
        records[film_id][key] = "yes"

    for line in (DATA / "subgenre-tags.txt").read_text().splitlines():
        if not line or line.startswith("#"):
            continue
        name, ids = line.split(":", 1)
        assert name in SUBGENRES, name
        for film_id in ids.split():
            if "tt" + film_id not in records:
                continue
            record = records["tt" + film_id]
            record["subgenres"] = sorted(set(record.get("subgenres", [])) | {name})

    for row in read_csv("territorial-grosses.csv"):
        imdb_id = row["imdb_id"]
        if imdb_id not in records:
            continue
        record = records[imdb_id]
        record["box_office_source"] = f"https://www.boxofficemojo.com/title/{imdb_id}/"
        record["box_office_retrieved"] = "2026-11-26"
        for region in MARKETS:
            field = f"{region}_gross_usd"
            if row[field]:
                record[field] = int(row[field])
                assert record[field] > 0

    local_releases = read_csv("official-local-grosses.csv") + read_csv("hk-first-run-grosses.csv")
    for row in local_releases:
        if row["imdb_id"] not in records:
            continue
        record = records[row["imdb_id"]]
        market = row.pop("market")
        row.pop("imdb_id")
        assert market in MARKETS
        row["gross"] = float(row["gross"])
        assert row["gross"] > 0
        assert row["currency"] == {"hk": "HKD", "tw": "TWD"}[market]
        assert f"{market}_official" not in record
        record[f"{market}_official"] = row

    output = {key: record for key, record in records.items() if record}
    (DATA / "market-evidence.json").write_text(json.dumps(output, ensure_ascii=False, indent=2) + "\n")

    for film in corpus:
        codes = output[film["imdb_id"]]
        film["category"] = {
            market: "transliteration" if codes[f"{market}_strategy"] == "borrowing" else codes[f"{market}_strategy"]
            for market in MARKETS
        }
    (DATA / "corpus.json").write_text(json.dumps(corpus, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    # The downloadable corpus includes the same per-market codes as the website.
    fields = [field for field in corpus[0] if field != "strategy_review_pending"]
    if "title_review_outcome" not in fields:
        fields.append("title_review_outcome")
    fields.extend(f"{market}_strategy" for market in MARKETS)
    fields.extend(f"{market}_strategy_human_checked" for market in MARKETS)
    with (DATA / "corpus.csv").open("w", encoding="utf-8-sig", newline="") as stream:
        writer = csv.DictWriter(stream, fields, lineterminator="\n")
        writer.writeheader()
        for film in corpus:
            record = {field: film.get(field, "") for field in fields}
            record["category"] = json.dumps(film["category"], separators=(",", ":"))
            for market in MARKETS:
                key = f"{market}_strategy"
                record[key] = film["category"][market]
                checked = f"{market}_strategy_human_checked"
                record[checked] = output[film["imdb_id"]].get(checked, "no")
            writer.writerow(record)


if __name__ == "__main__":
    main()
