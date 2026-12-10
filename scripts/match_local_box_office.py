#!/usr/bin/env python3
"""Match official local gross releases to the corpus by local title and release year."""

import argparse
import csv
import json
import unicodedata
from collections import Counter, defaultdict
from decimal import Decimal
from pathlib import Path

DATA = Path(__file__).resolve().parents[1] / "data"
TW_SOURCE = "https://data.gov.tw/dataset/94224"
HK_SOURCE = "https://data.gov.hk/en-data/dataset/hk-cstb-cstb_ccida-hkboxoffice-for-fdf-projects"


def normalize(title):
    return "".join(char for char in unicodedata.normalize("NFKC", title).casefold() if char.isalnum())


def match_taiwan(corpus, snapshot):
    releases = defaultdict(list)
    for release in snapshot["List"]:
        date = release["ReleaseDate"][:10]
        if "2016-12-01" <= date <= snapshot["End"][:10]:
            releases[normalize(release["Name"])].append(release)
    matches = []
    for film in corpus:
        title = normalize(film["tw_title"])
        candidates = [row for row in releases[title]
                      if film["year"] <= int(row["ReleaseDate"][:4]) <= film["year"] + 1]
        if len(candidates) != 1 or not candidates[0]["TotalAmounts"]:
            continue
        release = candidates[0]
        matches.append({
            "imdb_id": film["imdb_id"], "market": "tw", "currency": "TWD",
            "gross": format(Decimal(str(release["TotalAmounts"])), "f"),
            "source_title": release["Name"].strip(), "release_date": release["ReleaseDate"][:10],
            "data_as_of": snapshot["End"][:10], "source_url": TW_SOURCE, "source_reference": "",
        })
    return matches


def match_hong_kong(corpus, releases):
    titles = defaultdict(list)
    for release in releases:
        key = normalize(release["Film Title_EN"]), normalize(release["Film Title_TC"])
        titles[key].append(release)
    matches = []
    for film in corpus:
        candidates = titles[(normalize(film["source_text"]), normalize(film["hk_title"]))]
        if len(candidates) != 1:
            continue
        release = candidates[0]
        day, month, year = release["Last Update"].split("/")
        matches.append({
            "imdb_id": film["imdb_id"], "market": "hk", "currency": "HKD",
            "gross": format(Decimal(release["Hong Kong Box Office (HK$)"].strip()), "f"),
            "source_title": release["Film Title_TC"], "release_date": "",
            "data_as_of": f"{year}-{month}-{day}", "source_url": HK_SOURCE,
            "source_reference": release["Reference"],
        })
    return matches


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("taiwan_json", type=Path)
    parser.add_argument("hong_kong_csv", type=Path)
    args = parser.parse_args()
    corpus = json.loads((DATA / "corpus.json").read_text())
    with args.hong_kong_csv.open(encoding="utf-8-sig", newline="") as stream:
        records = match_hong_kong(corpus, csv.DictReader(stream))
    records += match_taiwan(corpus, json.loads(args.taiwan_json.read_text()))
    fields = ["imdb_id", "market", "currency", "gross", "source_title", "release_date",
              "data_as_of", "source_url", "source_reference"]
    with (DATA / "official-local-grosses.csv").open("w", encoding="utf-8", newline="") as stream:
        writer = csv.DictWriter(stream, fields, lineterminator="\n")
        writer.writeheader()
        writer.writerows(sorted(records, key=lambda row: (row["imdb_id"], row["market"])))
    print(dict(Counter(row["market"] for row in records)))


if __name__ == "__main__":
    main()
