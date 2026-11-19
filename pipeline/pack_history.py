# /// script
# requires-python = ">=3.11"
# dependencies = ["duckdb>=1.1"]
# ///
"""
Pack the one-time history download (h9gi-nx95, 2012-07-01 on; see data/raw/history/README.md)
into one Parquet file that build.py reads next to the nightly pull. Every column stays text,
exactly as Socrata sent it.

  in   data/raw/history/socrata/part-*.csv
  out  data/raw/history/crashes-history.parquet
       data/raw/history/history.json   {"through": last crash date, "rows": n}

The nightly job downloads both from the GitHub Release tagged "history" and fetches crashes
after "through". To refresh: download again, run this, and replace the two release files
(gh release upload history <files> --clobber).

Usage: uv run pipeline/pack_history.py
"""
import json
import pathlib

import duckdb

ROOT = pathlib.Path(__file__).resolve().parent.parent
DIR = ROOT / "data/raw/history"


def main() -> None:
    files = sorted((DIR / "socrata").glob("part-*.csv"))
    con = duckdb.connect()
    con.execute("CREATE TABLE h AS SELECT * FROM read_csv(?, all_varchar=true, header=true)", [[str(f) for f in files]])
    n, d, last = con.execute(
        "SELECT count(*), count(DISTINCT collision_id), max(CAST(split_part(crash_date, 'T', 1) AS DATE)) FROM h").fetchone()
    assert n == d, f"{n - d} repeated collision_id"
    out = DIR / "crashes-history.parquet"
    con.execute(f"COPY (SELECT * FROM h ORDER BY collision_id) TO '{out}' (FORMAT parquet, COMPRESSION zstd)")
    (DIR / "history.json").write_text(json.dumps({"through": str(last), "rows": n}) + "\n")
    print(f"wrote {out} ({out.stat().st_size / 1e6:.1f} MB), {n:,} rows through {last}")


if __name__ == "__main__":
    main()
