#!/usr/bin/env python3
"""Validate the horror-title corpus and the figures quoted in the report."""

from __future__ import annotations

import collections
import json
import math
import statistics
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
ROWS = json.loads((ROOT / "data" / "corpus.json").read_text(encoding="utf-8"))
METADATA = json.loads((ROOT / "data" / "metadata.json").read_text(encoding="utf-8"))

EXPECTED = {
    "equivalent": 162,
    "shared_core": 63,
    "genre_framing": 118,
    "distinct_recreation": 157,
}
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
    assert len(ROWS) == 500, f"Expected 500 rows, found {len(ROWS)}"
    assert len({row["id"] for row in ROWS}) == 500, "IDs are not unique"
    assert len({row["imdb_id"] for row in ROWS}) == 500, "IMDb IDs are not unique"
    assert all(REQUIRED <= row.keys() for row in ROWS), "A required field is missing"
    assert all(row["human_checked"] in {"yes", "no"} for row in ROWS)
    assert all(row["category"] in EXPECTED for row in ROWS)
    assert METADATA["candidate_pool"] > METADATA["sample_size"] == 500

    categories = collections.Counter(row["category"] for row in ROWS)
    assert dict(categories) == EXPECTED, f"Unexpected category counts: {categories}"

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
    assert summary["hk_average_length"] == 4.70
    assert summary["tw_average_length"] == 4.63
    assert summary["hk_longer"] == 123
    assert summary["tw_longer"] == 105
    assert summary["equal_length"] == 272
    assert summary["hk_titles_with_cue"] == 267
    assert summary["tw_titles_with_cue"] == 255
    assert all(math.isfinite(row["shared_run"]) for row in ROWS)
    print(json.dumps(summary, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
