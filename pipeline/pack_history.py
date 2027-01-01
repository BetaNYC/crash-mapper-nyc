# /// script
# requires-python = ">=3.11"
# dependencies = ["duckdb>=1.1"]
# ///
"""
Pack the older crashes (h9gi-nx95, 2012-07-01 to 2023-10-31) into one Parquet file that build.py reads
next to the nightly pull. Every column stays text, exactly as Socrata sent it.

NYPD goes back and corrects old crashes, so .github/workflows/refresh-history.yml reads them all again
once a month, runs this, and replaces the two files in the GitHub Release tagged "history". The nightly
job downloads both and fetches the crashes after "through".

  in   data/raw/history/socrata/part-*.csv    (fetch_crashes.py 2012-07-01 ... --through 2023-10-31)
  out  data/raw/history/crashes-history.parquet
       data/raw/history/history.json   {"through": last crash date, "rows": n, "read": the day}

--last FILE: the Parquet file in use now. Prints what the City changed since (Markdown). Writes nothing and
stops when crashes are missing: a column gone, over 1% fewer, or a month down over 20%. The same limits as
check_data.py; --fewer-ok: a person says that is right.

Usage: uv run pipeline/pack_history.py [--last FILE] [--fewer-ok]
"""
import argparse
import datetime as dt
import json
import pathlib

import duckdb

ROOT = pathlib.Path(__file__).resolve().parent.parent
DIR = ROOT / "data/raw/history"
COUNTS = {"Crashes": "count(*)", "People injured": "sum(number_of_persons_injured::INT)", "People killed": "sum(number_of_persons_killed::INT)"}


def compare(con: duckdb.DuckDBPyConnection, last: pathlib.Path) -> tuple[str, list[str]]:
    """What changed from `last` to the table h, as Markdown, and what looks lost."""
    con.execute(f"CREATE OR REPLACE VIEW l AS SELECT * FROM read_parquet('{last}')")
    cols = lambda t: [r[0] for r in con.execute(f"DESCRIBE {t}").fetchall()]  # noqa: E731
    gone = sorted(set(cols("l")) - set(cols("h")))
    if gone:
        return "", [f"no column {c}" for c in gone]
    one = lambda q: con.execute(q).fetchone()  # noqa: E731
    was, now = (one(f"SELECT {', '.join(COUNTS.values())} FROM {t}") for t in ("l", "h"))
    added = one("SELECT count(*) FROM h ANTI JOIN l USING (collision_id)")[0]
    removed = one("SELECT count(*) FROM l ANTI JOIN h USING (collision_id)")[0]
    differs = " OR ".join(f"coalesce(h.\"{c}\", '') <> coalesce(l.\"{c}\", '')" for c in cols("l") if c != "collision_id")
    edited = one(f"SELECT count(*) FROM h JOIN l USING (collision_id) WHERE {differs}")[0]
    lost = [f"only {now[0]:,} crashes, and {was[0]:,} in the last copy"] if now[0] < was[0] * .99 else []
    lost += [f"only {n} crashes in {m}, and {w} in the last copy" for m, w, n in con.execute("""
        SELECT m, w, coalesce(n, 0) FROM (SELECT crash_date[:7] AS m, count(*) AS w FROM l GROUP BY 1)
        LEFT JOIN (SELECT crash_date[:7] AS m, count(*) AS n FROM h GROUP BY 1) USING (m)
        WHERE coalesce(n, 0) < w * .8 ORDER BY m""").fetchall()]
    report = [f"Since the last copy, the City added {added:,} older crashes, took out {removed:,}, and edited {edited:,}.", "",
              "| | Last copy | Now | Change |", "|---|---:|---:|---:|",
              *(f"| {k} | {w:,} | {n:,} | {n - w:+,} |" for k, w, n in zip(COUNTS, was, now))]
    return "\n".join(report), lost


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--last", type=pathlib.Path)
    ap.add_argument("--fewer-ok", action="store_true")
    args = ap.parse_args()
    files = sorted((DIR / "socrata").glob("part-*.csv"))
    con = duckdb.connect()
    # a crash can come twice when rows move while the pages are read
    con.execute("CREATE TABLE h AS SELECT * FROM read_csv(?, all_varchar=true, header=true) QUALIFY row_number() OVER (PARTITION BY collision_id) = 1",
                [[str(f) for f in files]])
    if args.last:
        report, lost = compare(con, args.last)
        print(report)
        if lost and not (args.fewer_ok and report):
            raise SystemExit("\n".join(["Not kept:", *lost]))
    n, last = con.execute("SELECT count(*), max(crash_date)[:10] FROM h").fetchone()
    out = DIR / "crashes-history.parquet"
    con.execute(f"COPY (SELECT * FROM h ORDER BY collision_id) TO '{out}' (FORMAT parquet, COMPRESSION zstd)")
    (DIR / "history.json").write_text(json.dumps({"through": last, "rows": n, "read": str(dt.date.today())}) + "\n")
    print(f"\nKept {n:,} crashes through {last} ({out.stat().st_size / 1e6:.0f} MB).")


if __name__ == "__main__":
    main()
