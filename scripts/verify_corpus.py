#!/usr/bin/env python3
"""Validate the horror-title corpus and the figures quoted in the report."""

from __future__ import annotations

import collections
import csv
import json
import math
import re
import statistics
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
ROWS = json.loads((ROOT / "data" / "corpus.json").read_text(encoding="utf-8"))
METADATA = json.loads((ROOT / "data" / "metadata.json").read_text(encoding="utf-8"))

REQUIRED = {
    "id",
    "source_text",
    "target_text",
    "source",
    "category",
    "human_checked",
    "unit",
    "hk_title",
    "tw_title",
    "year",
    "imdb_id",
}


def main() -> None:
    assert len(ROWS) == METADATA["sample_size"]
    assert len({row["id"] for row in ROWS}) == len(ROWS), "IDs are not unique"
    assert len({row["imdb_id"] for row in ROWS}) == len(ROWS), "IMDb IDs are not unique"
    evidence = None
    if "english_original_screen" in METADATA:
        assert all(row["source_text"] == row["original_title"] and row["original_title_source"] for row in ROWS)
        evidence = json.loads((ROOT / "data" / "market-evidence.json").read_text())
        assert set(evidence) == {row["imdb_id"] for row in ROWS}
        for row in ROWS:
            if row.get("strategy_review_pending") == "yes":
                assert all(row[f"{market}_title_source"].startswith("https://") for market in ("hk", "tw"))
    else:
        assert METADATA["candidate_pool"] >= len(ROWS)
    assert all(REQUIRED <= row.keys() for row in ROWS), "A required field is missing"
    assert all(all(row[field] for field in ("source_text", "target_text", "source", "category")) for row in ROWS)
    assert all(re.search(r"\b20\d{2}-\d{2}-\d{2}\b", row["source"]) and "https://" in row["source"] for row in ROWS)
    assert all(row["human_checked"] in {"yes", "no"} for row in ROWS)
    if evidence is not None:
        export_file = ROOT / "data" / "corpus.csv"
        with export_file.open(encoding="utf-8-sig", newline="") as stream:
            exported_rows = list(csv.DictReader(stream))
        assert len(exported_rows) == len(ROWS)
        for row, exported in zip(ROWS, exported_rows):
            for field in ("imdb_id", "source_text", "target_text", "source", "human_checked"):
                assert exported[field] == row[field], (row["imdb_id"], field)
            assert row["category"] == json.loads(exported["category"])
            for market in ("hk", "tw"):
                code = evidence[row["imdb_id"]][f"{market}_strategy"]
                expected = "transliteration" if code == "borrowing" else code
                assert row["category"][market] == exported[f"{market}_strategy"] == expected
    audit_file = ROOT / "data" / "journal-title-audit.json"
    if audit_file.exists():
        audit = json.loads(audit_file.read_text(encoding="utf-8"))
        if "saved_to_corpus_on" in audit:
            by_imdb_id = {row["imdb_id"]: row for row in ROWS}
            assert len({film["imdb_id"] for film in audit["films"]}) == audit["sample_size"]
            for film in audit["films"]:
                row = by_imdb_id[film["imdb_id"]]
                assert row["human_checked"] == "yes"
                assert row["title_review_outcome"] == film["review_outcome"]
                for market, field in [("en", "source_text"), ("hk", "hk_title"), ("tw", "tw_title")]:
                    assert row[field] == film["titles"][market]["corpus_title"], (row["imdb_id"], field)

    categories = ({market: dict(collections.Counter(record[f"{market}_strategy"] for record in evidence.values()))
                   for market in ("hk", "tw")} if evidence is not None
                  else dict(collections.Counter(row["category"] for row in ROWS)))

    hk_lengths = [row["hk_length"] for row in ROWS]
    tw_lengths = [row["tw_length"] for row in ROWS]
    gaps = [row["length_gap"] for row in ROWS]
    summary = {
        "entries": len(ROWS),
        "categories": dict(categories),
        "human_checked": dict(collections.Counter(row["human_checked"] for row in ROWS)),
        "hk_average_length": round(statistics.mean(hk_lengths), 2),
        "tw_average_length": round(statistics.mean(tw_lengths), 2),
        "hk_longer": sum(gap > 0 for gap in gaps),
        "tw_longer": sum(gap < 0 for gap in gaps),
        "equal_length": sum(gap == 0 for gap in gaps),
        "hk_titles_with_cue": sum(row["hk_horror_cue"] for row in ROWS),
        "tw_titles_with_cue": sum(row["tw_horror_cue"] for row in ROWS),
    }
    assert all(math.isfinite(row["shared_run"]) for row in ROWS)
    print(json.dumps(summary, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
