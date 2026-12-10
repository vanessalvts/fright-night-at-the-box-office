#!/usr/bin/env python3
"""Select Mainland China reference titles from IMDb, Wikidata and film catalogues."""

import argparse
import csv
import gzip
import json
from pathlib import Path
from urllib.parse import urlparse

from build_corpus import choose_alias, has_cjk

DATA = Path(__file__).resolve().parents[1] / "data"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("akas", type=Path)
    parser.add_argument("snapshot", help="Publication date of the IMDb AKAs snapshot")
    parser.add_argument("--wikidata-labels", type=Path, help="Saved title-ID keyed Wikidata entities")
    args = parser.parse_args()
    ids = {row["imdb_id"] for row in json.loads((DATA / "corpus.json").read_text())}
    candidates = {}
    with gzip.open(args.akas, "rb") as stream:
        header = next(stream).decode("utf-8").rstrip("\r\n").split("\t")
        for line in stream:
            film_id, _, rest = line.partition(b"\t")
            if b"\tCN\t" not in rest:
                continue
            imdb_id = film_id.decode("ascii")
            if imdb_id not in ids:
                continue
            fields = next(csv.reader([line.decode("utf-8")], delimiter="\t", quoting=csv.QUOTE_NONE))
            if len(fields) != len(header):
                continue
            row = dict(zip(header, fields))
            if row["region"] == "CN" and has_cjk(row["title"]):
                candidates.setdefault(imdb_id, []).append(row)
    aliases = {}
    for imdb_id, entries in sorted(candidates.items()):
        selected = choose_alias(entries)
        aliases[imdb_id] = {
            "cn_title": selected["title"],
            "cn_title_provider": "IMDb AKAs",
            "cn_title_source": f"https://www.imdb.com/title/{imdb_id}/releaseinfo/",
            "cn_title_snapshot": args.snapshot,
            "cn_title_aka_order": selected["ordering"],
        }
    if args.wikidata_labels:
        entity_by_film = json.loads(args.wikidata_labels.read_text())
        for imdb_id, entity in entity_by_film.items():
            label = entity.get("labels", {}).get("zh-cn", {}).get("value")
            if imdb_id in ids and imdb_id not in aliases and label and has_cjk(label):
                aliases[imdb_id] = {
                    "cn_title": label,
                    "cn_title_provider": "Wikidata",
                    "cn_title_source": f"https://www.wikidata.org/w/index.php?oldid={entity['lastrevid']}",
                    "cn_title_snapshot": entity["modified"][:10],
                }

    with (DATA / "mainland-catalogue-titles.csv").open(encoding="utf-8", newline="") as stream:
        seen = set()
        for row in csv.DictReader(stream):
            imdb_id = row["imdb_id"]
            source = urlparse(row["url"])
            if imdb_id not in ids:
                continue
            if (imdb_id in seen or not has_cjk(row["title"])
                    or source.scheme != "https" or not source.netloc):
                raise ValueError(f"Invalid or duplicate catalogue reference for {imdb_id}")
            seen.add(imdb_id)
            aliases.setdefault(imdb_id, {
                "cn_title": row["title"],
                "cn_title_provider": row["provider"],
                "cn_title_source": row["url"],
                "cn_title_snapshot": row["retrieved"],
            })

    (DATA / "mainland-titles.json").write_text(json.dumps(aliases, ensure_ascii=False, indent=2, sort_keys=True) + "\n")
    print(f"{len(aliases)} of {len(ids)} films have a Mainland China reference title.")


if __name__ == "__main__":
    main()
