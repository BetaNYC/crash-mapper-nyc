# /// script
# requires-python = ">=3.11"
# dependencies = ["duckdb>=1.1"]
# ///
"""
Stops (exit 1) if a license plate column name is in any built file: every Parquet file's columns, every
packed file's columns and notes (pipeline/packed.py), every JSON file's names, and every file's contents
under the folder given (default site/static/data). License plates
are never downloaded (fetch_summons.py NEVER; Data SOP rule 7); this is the last guard before a
deploy publishes anything.

Usage: uv run pipeline/check_no_plates.py [FOLDER]
"""
import json
import pathlib
import sys

import duckdb

PLATES = ("reg_plate_num", "reg_state_cd")


def plate_like(col: str) -> bool:
    """A column that may hold a plate under another name ("plate", "Plate_ID", "reg_state")."""
    c = col.lower()
    return c in PLATES or "plate" in c or "reg_state" in c


def names(x) -> set[str]:
    """Every name (key) in a JSON value, however deep."""
    if isinstance(x, dict):
        return set(x).union(*map(names, x.values()))
    return set().union(*map(names, x)) if isinstance(x, list) else set()


def fields(f: pathlib.Path, data: bytes) -> set[str]:
    """The names of what a file holds: a packed file's columns and notes, a JSON file's keys."""
    if data[:4] == b"BMC1":
        notes = json.loads(data[8 : 8 + int.from_bytes(data[4:8], "little")])
        return {c[0] for c in notes["columns"]} | names(notes["meta"])
    return names(json.loads(data)) if f.suffix in (".json", ".geojson") else set()


def plate_hits(folder: pathlib.Path) -> list[str]:
    hits = []
    for f in sorted(folder.rglob("*")):
        if not f.is_file():
            continue
        if f.suffix == ".parquet":
            cols = [r[0] for r in duckdb.sql(f"DESCRIBE SELECT * FROM read_parquet('{f}')").fetchall()]
            hits += [f"{f}: column {c}" for c in cols if plate_like(c)]
        else:
            text = f.read_bytes()
            hits += [f"{f}: text {p}" for p in PLATES if p.encode() in text]
            hits += [f"{f}: field {c}" for c in sorted(fields(f, text) - set(PLATES)) if plate_like(c)]  # those two are found as text
    return hits


def main() -> None:
    folder = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else "site/static/data")
    hits = plate_hits(folder)
    for h in hits:
        print(h)
    if hits:
        sys.exit("license plate column names in the built data; not publishing")
    print(f"no license plate columns in {folder}")


if __name__ == "__main__":
    main()
