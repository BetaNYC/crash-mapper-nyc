# /// script
# requires-python = ">=3.11"
# dependencies = ["duckdb>=1.1"]
# ///
"""
Stops (exit 1) if a license plate column name is in any built file: every Parquet file's columns
and every text file's contents under the folder given (default site/static/data). License plates
are never downloaded (fetch_summons.py NEVER; Data SOP rule 7); this is the last guard before a
deploy publishes anything.

Usage: uv run pipeline/check_no_plates.py [FOLDER]
"""
import pathlib
import sys

import duckdb

PLATES = ("reg_plate_num", "reg_state_cd")


def plate_like(col: str) -> bool:
    """A column that may hold a plate under another name ("plate", "Plate_ID", "reg_state")."""
    c = col.lower()
    return c in PLATES or "plate" in c or "reg_state" in c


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
