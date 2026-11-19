# /// script
# requires-python = ">=3.11"
# dependencies = ["duckdb>=1.1"]
# ///
"""
Compare our rebuilt table with the live CARTO table (chekpeds.crashes_all_prod_v2),
read through CARTO's public SQL API, the same endpoint crashmapper.org reads.

1. Monthly totals for the whole window.
2. Every column, row by row (matched on socrata_id), for one sample month.

Usage: uv run pipeline/validate.py [YYYY-MM]   (default 2026-10)
Writes data/validation/report.md
"""
import json
import pathlib
import subprocess
import sys

import duckdb

ROOT = pathlib.Path(__file__).resolve().parent.parent
OURS = ROOT / "data/crashes_all_prod_v2.parquet"
OUTDIR = ROOT / "data/validation"
CARTO = "https://chekpeds.carto.com/api/v2/sql"
SKIP = {"cartodb_id", "the_geom", "the_geom_webmercator"}  # cartodb_id is CARTO's row number


def carto(sql: str, fmt: str = "json"):
    # curl, not urllib: uses the system certificate store
    body = subprocess.run(["curl", "-sfS", "--max-time", "300", "-G", CARTO,
                           "--data-urlencode", f"q={sql}", "--data-urlencode", f"format={fmt}"],
                          check=True, capture_output=True).stdout
    return body if fmt != "json" else json.loads(body)


def main() -> None:
    month = sys.argv[1] if len(sys.argv) > 1 else "2026-10"
    y, m = map(int, month.split("-"))
    OUTDIR.mkdir(parents=True, exist_ok=True)
    con = duckdb.connect()
    con.execute(f"CREATE VIEW ours AS SELECT * FROM '{OURS}'")
    lo, hi = con.execute("SELECT min(date_val), max(date_val) FROM ours").fetchone()
    lines = [f"# Validation against CARTO crashes_all_prod_v2", "", f"Our window: {lo} .. {hi}", ""]

    # 1. monthly totals
    agg = "count(*) n, sum(number_of_persons_injured) inj, sum(number_of_persons_killed) kil"
    theirs = carto(
        f"SELECT year, month, {agg} FROM crashes_all_prod_v2 "
        f"WHERE date_val >= '{lo:%Y-%m-%d}' AND date_val <= '{hi:%Y-%m-%d %H:%M}' GROUP BY 1,2 ORDER BY 1,2"
    )["rows"]
    t = {(r["year"], r["month"]): r for r in theirs}
    o = {(r[0], r[1]): r for r in con.execute(f"SELECT year, month, {agg} FROM ours GROUP BY 1,2 ORDER BY 1,2").fetchall()}
    lines += ["## 1. Monthly totals (ours / CARTO)", "", "| month | crashes | injured | killed |", "|---|---|---|---|"]
    tot = [0, 0, 0, 0, 0, 0]
    for k in sorted(set(t) | set(o)):
        a = o.get(k, (0, 0, 0, 0, 0)); b = t.get(k, {"n": 0, "inj": 0, "kil": 0})
        tot = [tot[0] + a[2], tot[1] + b["n"], tot[2] + a[3], tot[3] + b["inj"], tot[4] + a[4], tot[5] + b["kil"]]
        lines.append(f"| {k[0]}-{k[1]:02d} | {a[2]:,} / {b['n']:,} | {a[3]:,} / {b['inj']:,} | {a[4]:,} / {b['kil']:,} |")
    lines.append(f"| **all** | {tot[0]:,} / {tot[1]:,} | {tot[2]:,} / {tot[3]:,} | {tot[4]:,} / {tot[5]:,} |")

    # 2. row-by-row for one month
    csv = OUTDIR / f"carto_{month}.csv"
    csv.write_bytes(carto(f"SELECT * FROM crashes_all_prod_v2 WHERE year = {y} AND month = {m}", "csv"))
    con.execute(f"CREATE TABLE theirs AS SELECT * FROM read_csv('{csv}', all_varchar=true)")
    ocols = [c[0] for c in con.execute("DESCRIBE ours").fetchall()]
    tcols = [c[0] for c in con.execute("DESCRIBE theirs").fetchall()]
    same_order = [c for c in ocols if c not in SKIP] == [c for c in tcols if c not in SKIP]
    nt, no, both = con.execute(f"""
      SELECT (SELECT count(*) FROM theirs), (SELECT count(*) FROM ours WHERE year={y} AND month={m}),
             (SELECT count(*) FROM theirs t JOIN ours o USING (socrata_id))""").fetchone()
    lines += ["", f"## 2. Every column, row by row, {month}", "",
              f"- Columns: ours {len(ocols)}, CARTO {len(tcols)}; same names in same order: **{same_order}**",
              f"- Rows: ours {no:,}, CARTO {nt:,}, matched on socrata_id {both:,}", "",
              "| column | rows that differ | example (ours vs CARTO) |", "|---|---|---|"]

    def norm(expr: str, col: str, side: str) -> str:
        # compare as text, after making formats line up (arrays, booleans, numbers, timestamps)
        if col in ("vehicle_type", "contributing_factor"):
            if side == "o":
                return f"array_to_string({expr}, '|')"
            return f"replace(replace(replace(trim({expr}, '{{}}'), '\"', ''), ',', '|'), '\\\\', '')"
        if col == "date_val":
            return f"strftime({expr}::TIMESTAMP, '%Y-%m-%d %H:%M')" if side == "o" else f"strftime(strptime(left({expr}, 16), '%Y-%m-%d %H:%M'), '%Y-%m-%d %H:%M')"
        if col.startswith("hasvehicle") or col == "bike_blame":
            return f"CAST({expr} AS VARCHAR)" if side == "o" else f"CAST(CASE {expr} WHEN 'true' THEN 'true' WHEN 'false' THEN 'false' END AS VARCHAR)"
        return f"coalesce(CAST(round(TRY_CAST({expr} AS DOUBLE), 6) AS VARCHAR), nullif(CAST({expr} AS VARCHAR), ''))"

    diffs = {}
    for c in ocols:
        if c in SKIP or c not in tcols:
            continue
        a, b = norm(f"o.{c}", c, "o"), norm(f"t.{c}", c, "t")
        n, ex = con.execute(f"""
          SELECT count(*), any_value(o.socrata_id || ': ' || coalesce({a},'∅') || ' vs ' || coalesce({b},'∅'))
          FROM theirs t JOIN ours o USING (socrata_id) WHERE {a} IS DISTINCT FROM {b}""").fetchone()
        diffs[c] = n
        if n:
            lines.append(f"| {c} | {n:,} ({n / both:.1%}) | `{ex}` |")
    # Which differences come from our logic, not from the City editing a record later?
    # Inputs = what the City publishes. If every input matches and a derived column still
    # differs, that is a defect in our port.
    inputs = ["number_of_persons_injured", "number_of_persons_killed", "number_of_pedestrian_injured",
              "number_of_pedestrian_killed", "number_of_cyclist_injured", "number_of_cyclist_killed",
              "number_of_motorist_injured", "number_of_motorist_killed", "on_street_name", "cross_street_name",
              "off_street_name", "zip_code", "latitude", "longitude", "date_val", "vehicle_type", "contributing_factor"]
    same_inputs = " AND ".join(f"({norm(f'o.{c}', c, 'o')}) IS NOT DISTINCT FROM ({norm(f't.{c}', c, 't')})" for c in inputs)
    n_edited = con.execute(f"SELECT count(*) FROM theirs t JOIN ours o USING (socrata_id) WHERE NOT ({same_inputs})").fetchone()[0]
    derived = [c for c in diffs if c not in inputs and c != "businessdistrict"]
    bad = []
    for c in derived:
        a, b = norm(f"o.{c}", c, "o"), norm(f"t.{c}", c, "t")
        k = con.execute(f"SELECT count(*) FROM theirs t JOIN ours o USING (socrata_id) WHERE ({same_inputs}) AND {a} IS DISTINCT FROM {b}").fetchone()[0]
        if k:
            bad.append(f"| {c} | {k} |")
    lines += ["", "### Where the differences come from", "",
              f"- {n_edited} of {both:,} rows ({n_edited / both:.1%}): the City's own fields differ. We read today's "
              "Open Data; CARTO kept the version it loaded earlier. These are City edits, not our logic.",
              f"- Rows where every City field matches but one of our {len(derived)} calculated columns differs: "
              f"**{sum(int(x.split('|')[2]) for x in bad) if bad else 0}**"]
    if bad:
        lines += ["", "| calculated column | rows |", "|---|---|", *bad]
    clean = [c for c, n in diffs.items() if n == 0]
    lines += ["", f"**{len(clean)} of {len(diffs)} compared columns match on every row.**", ""]
    (OUTDIR / "report.md").write_text("\n".join(lines))
    print("\n".join(lines))


if __name__ == "__main__":
    main()
