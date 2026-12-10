#!/usr/bin/env python3
"""Screen the existing title corpus against the originalTitle field in IMDb Basics."""
import argparse
import csv
import gzip
import json
import re
import unicodedata
from pathlib import Path

DATA = Path(__file__).resolve().parents[1] / "data"
HAN = re.compile(r"[\u3400-\u9fff]")
LATIN = re.compile(r"[A-Za-z]")
# These are documented English title variants for the same work.
ENGLISH_VARIANTS = {
    "tt0061655", "tt0370263", "tt4263482", "tt6566576", "tt9701940", "tt9701942",
}
# Supplement records marked "film" used the English Wikidata label as a fallback.
# For these English productions, publisher or original-title records confirm it.
SUPPLEMENT_CONFIRMED = {
    272: "https://www.imdb.com/title/tt1275786/releaseinfo/",
    294: "https://www.20thcenturystudios.com/movies/predators",
    304: "https://www.marvel.com/tv-shows/werewolf-by-night/1",
    335: "https://www.imdb.com/title/tt2002718/releaseinfo/",
    344: "https://a24films.com/films/dream-scenario",
    365: "https://www.youtube.com/watch?v=hJiPAJKjUVg",
    368: "https://www.universalpicturesathome.com/movies/abigail-2024",
    392: "https://a24films.com/films/eddington",
    417: "https://www.imdb.com/title/tt3605418/releaseinfo/",
    453: "https://press.disney.co.uk/press-kit/deadpool-and-wolverine",
    468: "https://www.searchlightpictures.com/nightmarealley",
}
AMBIGUOUS_OR_NON_ENGLISH = {
    5, 14, 17, 49, 52, 77, 102, 114, 122, 158, 176, 223, 225, 241,
    274, 280, 315, 325, 334, 343, 390, 405, 409, 414, 418, 455, 481,
    482, 491, 498,
}


def normalize(value):
    return "".join(c for c in unicodedata.normalize("NFKC", value).casefold() if c.isalnum())


def read_originals(snapshot, ids):
    pending = {i.encode("ascii") for i in ids}
    titles = {}
    with gzip.open(snapshot, "rb") as stream:
        header = next(stream).strip().split(b"\t")
        index = header.index(b"originalTitle")
        for line in stream:
            ident = line.partition(b"\t")[0]
            if ident in pending:
                titles[ident.decode("ascii")] = line.rstrip(b"\r\n").split(b"\t")[index].decode("utf-8")
                pending.remove(ident)
                if not pending:
                    break
    return titles


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("baseline", type=Path, help="JSON export of the original 500-film corpus")
    parser.add_argument("basics", type=Path, help="IMDb title.basics.tsv.gz or an extracted IMDb-ID to original-title JSON")
    parser.add_argument("snapshot_date", help="IMDb Basics snapshot date")
    args = parser.parse_args()
    baseline = json.loads(args.baseline.read_text())
    originals = (json.loads(args.basics.read_text()) if args.basics.suffix == ".json"
                 else read_originals(args.basics, {r["imdb_id"] for r in baseline}))
    kept, audit = [], []
    for row in baseline:
        ident = row["imdb_id"]
        number = int(row["id"])
        source = row["source_text"]
        evidence = f"https://www.imdb.com/title/{ident}/releaseinfo/"
        original = originals.get(ident)
        if original:
            basis = "IMDb Basics " + args.snapshot_date
        elif row["title_type"] != "film":
            original = row["original_title"]
            basis = "Archived IMDb Basics (November 2026)"
        elif number in SUPPLEMENT_CONFIRMED:
            original = source
            basis = "Original English release corroborated separately"
            evidence = SUPPLEMENT_CONFIRMED[number]
        else:
            original = ""
            basis = "Original title not established"
        if not original or original == r"\N":
            reason = "Original title not established"
        elif not all(HAN.search(row[m + "_title"]) for m in ("hk", "tw")):
            reason = "Missing a Chinese title in one or both markets"
        elif not LATIN.search(original) or HAN.search(original) or number in AMBIGUOUS_OR_NON_ENGLISH:
            reason = "Non-English or ambiguous original title"
        elif normalize(source) != normalize(original) and ident not in ENGLISH_VARIANTS:
            reason = "English release title differs from the recorded original"
        else:
            reason = "Included"
            kept.append({**row, "original_title": original, "source_text": original, "key_term": original,
                         "original_title_source": evidence})
        audit.append({
            "imdb_id": ident,
            "prior_english_release_title": source,
            "imdb_original_title": original,
            "decision": reason,
            "evidence_basis": basis,
            "source": evidence,
        })
    assert len(kept) >= 50, "Too few eligible films; check the snapshot and rules"
    (DATA / "corpus.json").write_text(json.dumps(kept, ensure_ascii=False, indent=2) + "\n")
    for path, rows, encoding in [
        (DATA / "corpus.csv", kept, "utf-8-sig"),
        (DATA / "english-original-screen.csv", audit, "utf-8"),
    ]:
        with path.open("w", encoding=encoding, newline="") as stream:
            writer = csv.DictWriter(stream, rows[0].keys(), lineterminator="\n")
            writer.writeheader()
            writer.writerows(rows)
    metadata_path = DATA / "metadata.json"
    metadata = json.loads(metadata_path.read_text())
    metadata["english_original_screen"] = {
        "baseline_size": len(baseline),
        "snapshot_date": args.snapshot_date,
        "source": "https://datasets.imdbws.com/title.basics.tsv.gz",
        "audit": "english-original-screen.csv",
    }
    metadata["sample_size"] = len(kept)
    metadata["inclusion_filters"] = [
        value for value in metadata["inclusion_filters"]
        if value != "English release alias from US, GB, CA, AU, or NZ"
    ]
    original_filter = "English original title confirmed from IMDb Basics, with a Chinese title in each market"
    if original_filter not in metadata["inclusion_filters"]:
        metadata["inclusion_filters"].append(original_filter)
    metadata_path.write_text(json.dumps(metadata, ensure_ascii=False, indent=2) + "\n")
    print(f"Retained {len(kept)} of {len(baseline)} films using IMDb Basics originals.")


if __name__ == "__main__":
    main()
