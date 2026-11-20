# /// script
# requires-python = ">=3.11"
# dependencies = ["duckdb>=1.1"]
# ///
"""
Illegal parking complaints to 311, for the map's "Illegal parking (311)" layer (#36).

Source: BoardStat (BetaNYC), which pulls "311 Service Requests from 2020 to Present"
(erm2-nwe9, NYC 311 via NYC Open Data) every night and publishes it at
https://www.beta.nyc/boardstat/data/. This script reads BoardStat's published files, never
the City's servers: manifest.json, then each district file in detail/cd/<id>.parquet
(every located request in that community district, one row per request). DuckDB reads them
in place with HTTP range requests, and only the columns used here: about 42% of the bytes
(measured 2026-11-20: 5.9 MB of the 13.8 MB file for Brooklyn CD 6).

What BetaNYC changes (say so wherever this is shown):
- keeps complaint_type = 'Illegal Parking' only (every descriptor);
- keeps January 2020 (BoardStat's start) through the newest crash in the crash data, so the
  complaints cover the same dates as the crashes;
- rounds each point to 5 decimals (about 1 m) and counts complaints per point, month and
  descriptor (one row per group, `n` complaints);
- places each point in the same boundaries as the crashes (build.py's tables and rules), so
  the map's area filter works on both the same way.

Inputs
  site/static/data/meta.json          the crash data's dates (written by build.py)
  data/reference/boundaries_wkb/*.csv the same boundary tables build.py uses
Output
  site/static/data/parking/YYYY-MM.parquet   one file per month
  site/static/data/parking/meta.json         months, sizes, counts, source

Nightly: only what can still change (#36, Noel 2026-11-20)
  A full read is about 365 MB of range reads from beta.nyc. When the months built last time are
  still here (the deploy keeps site/static/data/parking in an Actions cache) and were built by
  the same code and boundaries, a nightly reads again only the months BoardStat may have changed
  and keeps the rest. Which months, and why: pipeline/parking_months.py. Once a week, and
  whenever anything looks off, it reads everything.

Usage: uv run pipeline/build_parking.py [--source URL_OR_DIR] [--full]
  --source  BoardStat's data folder (default https://www.beta.nyc/boardstat/data/).
            A local folder with the same layout works too, for tests.
  --full    read every month, even if saved months could be reused.
"""
import argparse
import datetime as dt
import hashlib
import json
import pathlib
import sys
import time

import duckdb

from build import BOUNDARIES, REF, SITE  # same boundary tables and rules as the crashes
from parking_months import plan

BOARDSTAT = "https://www.beta.nyc/boardstat/data/"
OUT = SITE / "parking"
HERE = pathlib.Path(__file__).resolve().parent
TABLES = ["nyc_borough", "nyc_highcrash_intersections", *[v[0] for v in BOUNDARIES.values()]]


def fingerprint() -> str:
    """Saved months are reused only if this matches: the code that builds them and the boundary
    tables that place each point. Change any of these files and the next build reads everything."""
    h = hashlib.sha256()
    for f in [HERE / "build_parking.py", HERE / "parking_months.py", HERE / "build.py",
              *[REF / "boundaries_wkb" / (t + ".csv") for t in TABLES]]:
        h.update(f.name.encode() + b"\0" + f.read_bytes())
    return h.hexdigest()[:16]


def read_sigs(con: duckdb.DuckDBPyConnection, base: str) -> dict[str, str] | None:
    """One short signature per month of BoardStat's own Illegal Parking counts per community
    district (agg/month_type.parquet, written by BoardStat's build). If a month's signature is the
    same as last night's, no complaint in it was added, removed or moved to another district."""
    try:
        rows = con.execute(
            """SELECT year_month, string_agg(geo_id || ':' || n, ',' ORDER BY geo_id)
            FROM read_parquet(?) WHERE geo_kind = 'cd' AND complaint_type = 'Illegal Parking'
            GROUP BY 1""", [base + "agg/month_type.parquet"]).fetchall()
    except duckdb.Error as e:
        print(f"could not read BoardStat's monthly counts ({e}); reading every month")
        return None
    return {m: hashlib.sha256(s.encode()).hexdigest()[:12] for m, s in rows}


def http_bytes(con: duckdb.DuckDBPyConnection) -> int | None:
    """Bytes received from beta.nyc so far (DuckDB's HTTP log), or None for a local folder."""
    try:
        return int(con.execute("""SELECT coalesce(sum(TRY_CAST(response.headers['Content-Length'] AS BIGINT)), 0)
            FROM duckdb_logs_parsed('HTTP') WHERE request.type = 'GET'""").fetchone()[0])
    except duckdb.Error:
        return None


def read_manifest(con: duckdb.DuckDBPyConnection, base: str) -> dict:
    # read_text goes through httpfs for a URL and the disk for a folder, so both work the same.
    text = con.execute("SELECT content FROM read_text(?)", [base + "manifest.json"]).fetchone()[0]
    return json.loads(text)


def load_complaints(con: duckdb.DuckDBPyConnection, base: str, man: dict, through: str,
                    months: list[str]) -> None:
    """Illegal Parking complaints in `months` (YYYY-MM), up to the newest crash date.
    BoardStat's district files are sorted by date in row groups of about a year, plus one group
    of late rows, so a lower bound on created_date lets DuckDB skip the older groups' bytes."""
    files = [base + d["file"] for d in man["districts"]["cd"]]
    con.execute(
        """CREATE OR REPLACE TABLE ip AS
        SELECT latitude, longitude, created_date, descriptor, incident_address
        FROM read_parquet(?)
        WHERE complaint_type = 'Illegal Parking'
          AND created_date >= CAST(? AS TIMESTAMP)
          AND created_date < CAST(? AS DATE) + INTERVAL 1 DAY
          AND strftime(created_date, '%Y-%m') IN (SELECT unnest(?))
          AND latitude IS NOT NULL AND longitude IS NOT NULL""",
        [files, months[0] + "-01", through, months],
    ).fetchall()


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--source", default=BOARDSTAT)
    ap.add_argument("--full", action="store_true", help="read every month")
    args = ap.parse_args()
    base = args.source if args.source.endswith("/") else args.source + "/"

    crash_meta = json.loads((SITE / "meta.json").read_text())
    through = crash_meta["max_date"][:10]  # newest crash, YYYY-MM-DD
    con = duckdb.connect()
    con.execute("INSTALL spatial; LOAD spatial;").fetchall()
    if base.startswith("http"):
        con.execute("INSTALL httpfs; LOAD httpfs;").fetchall()
        try:  # to report how much we read from beta.nyc
            con.execute("CALL enable_logging('HTTP')").fetchall()
        except duckdb.Error:
            pass

    # What was saved last time (the deploy restores it from its cache), and its fingerprint.
    fp = fingerprint()
    saved = None
    if (OUT / "meta.json").exists() and not args.full:
        saved = json.loads((OUT / "meta.json").read_text())
    on_disk = {m["month"] for m in (saved or {}).get("months", []) if (OUT / f"{m['month']}.parquet").exists()}
    today = dt.datetime.now(dt.timezone.utc).date()

    # BoardStat publishes once a night by swapping its whole data folder. A swap in the middle
    # of our range reads could mix two nights' bytes in one file, so read the manifest before
    # and after; if it changed, read everything again (twice at most, then give up loudly).
    t0 = time.time()
    for attempt in range(3):
        man = read_manifest(con, base)
        sigs = read_sigs(con, base)
        boardstat_day = dt.date.fromisoformat(man["generated_at"][:10])
        todo = plan(saved, fingerprint=fp, through=through, boardstat_day=boardstat_day,
                    sigs=sigs, on_disk=on_disk, today=today)
        load_complaints(con, base, man, through, todo["months"])
        if read_manifest(con, base)["generated_at"] == man["generated_at"]:
            break
        print(f"BoardStat published a new build while we read it; reading again ({attempt + 1})")
    else:
        sys.exit("BoardStat kept changing while we read it; try again later")
    read = todo["months"]
    n_raw = con.execute("SELECT count(*) FROM ip").fetchone()[0]
    got = http_bytes(con) if base.startswith("http") else None
    print(f"BoardStat build {man['generated_at']}: "
          f"{'full read' if todo['full'] else 'nightly read'} of {len(read)} month(s), {read[0]}..{read[-1]}: "
          f"{todo['why']}")
    print(f"  {n_raw:,} Illegal Parking complaints in {time.time() - t0:.0f} s"
          + (f", {got / 1e6:.1f} MB read from beta.nyc" if got is not None else ""))
    if n_raw == 0 and todo["full"]:
        sys.exit("no Illegal Parking complaints read; not writing an empty layer")

    # ---- counts per point, month and descriptor
    con.execute("""
    CREATE TABLE g AS
    -- Points to 5 decimals (about 1 m), kept as whole numbers (degrees x 100,000): files about half
    -- the size of full doubles (measured on 2026-10: 705 KB -> 377 KB with the sort below).
    WITH a AS (
      SELECT CAST(round(latitude * 1e5) AS INTEGER) AS lat5, CAST(round(longitude * 1e5) AS INTEGER) AS lon5,
        CAST(year(created_date) AS INTEGER) AS year, CAST(month(created_date) AS INTEGER) AS month,
        coalesce(descriptor, '(no description)') AS descriptor,
        nullif(trim(incident_address), '') AS addr, count(*) AS k
      FROM ip GROUP BY ALL)
    SELECT lat5, lon5, year, month, descriptor, CAST(sum(k) AS INTEGER) AS n,
      -- the address most complaints at this point give; a tie goes to the same address every
      -- build (mode() picked one at random, so a rebuild of an unchanged month could differ)
      arg_max(addr, (k, addr)) FILTER (WHERE addr IS NOT NULL) AS addr
    FROM a GROUP BY ALL
    """)

    # ---- boundaries: exactly as build.py places crashes (points, not complaints, to save work)
    for t in TABLES:
        con.execute(f"""CREATE TABLE {t} AS
          SELECT * EXCLUDE (the_geom, cartodb_id), CAST(cartodb_id AS INTEGER) AS cartodb_id,
                 ST_GeomFromHEXEWKB(the_geom) AS geom
          FROM read_csv('{REF / 'boundaries_wkb' / (t + '.csv')}', all_varchar=true)""")
    con.execute("CREATE TABLE pts AS SELECT DISTINCT lat5, lon5, ST_Point(lon5 / 1e5, lat5 / 1e5) AS geom FROM g")
    # build.py first drops points outside the extent of the borough polygons; same here.
    con.execute("""DELETE FROM pts WHERE NOT ST_Intersects(geom,
      (SELECT ST_Envelope(ST_Union_Agg(geom)) FROM nyc_borough))""")
    con.execute("""CREATE TABLE j_borough AS
      SELECT p.lat5, p.lon5, arg_min(b.borough, b.cartodb_id) AS v
      FROM pts p JOIN nyc_borough b ON ST_Intersects(p.geom, b.geom) GROUP BY 1, 2""")
    for col, (tbl, cast) in BOUNDARIES.items():
        con.execute(f"""CREATE TABLE j_{col} AS
          SELECT p.lat5, p.lon5,
            arg_min({cast}, [CASE WHEN ST_Within(p.geom, t.geom) THEN 0 ELSE 1 END, t.cartodb_id]) AS v
          FROM pts p JOIN {tbl} t ON ST_Intersects(p.geom, t.geom) GROUP BY 1, 2""")
    con.execute("""CREATE TABLE j_intersection AS
      SELECT p.lat5, p.lon5,
        arg_min(CONCAT(UPPER(i.borough), ', ', i.name, '|', i.cartodb_id), i.cartodb_id) AS v
      FROM pts p JOIN nyc_highcrash_intersections i ON ST_Within(p.geom, i.geom) GROUP BY 1, 2""")
    cols = ["borough", *BOUNDARIES, "intersection"]
    joins = "\n".join(f"LEFT JOIN j_{c} USING (lat5, lon5)" for c in cols)
    con.execute(f"""CREATE TABLE web AS
      SELECT g.year, g.month, g.lat5, g.lon5, g.descriptor, g.n, g.addr,
        coalesce(j_borough.v, '') AS borough,
        {', '.join(f'j_{c}.v AS {c}' for c in BOUNDARIES)}, j_intersection.v AS intersection
      FROM g {joins}""")

    # ---- one file per month read tonight; the other months keep last night's file
    OUT.mkdir(parents=True, exist_ok=True)
    months = con.execute("""SELECT year, month, sum(n), count(*) FROM web
      GROUP BY 1, 2 ORDER BY 1, 2""").fetchall()
    fresh = {}
    for y, m, n, rows in months:
        name = f"{y}-{m:02d}"
        path = OUT / f"{name}.parquet"
        tmp = OUT / f".{name}.parquet.tmp"  # written whole, then swapped in, so a crash never leaves half a month
        # sorted by community board, then place: the boundary columns then come in long runs and
        # compress to almost nothing (483 KB -> 377 KB against sorting by place alone)
        con.execute(f"""COPY (SELECT * EXCLUDE (year, month), year, month FROM web
            WHERE year = {y} AND month = {m} ORDER BY community_board, lon5, lat5, descriptor)
          TO '{tmp}' (FORMAT parquet, COMPRESSION zstd)""").fetchall()
        tmp.replace(path)
        fresh[name] = {"month": name, "complaints": int(n), "rows": int(rows),
                       "bytes": path.stat().st_size, "boardstat_sig": (sigs or {}).get(name)}
    kept = {m["month"]: m for m in (saved or {}).get("months", [])
            if not todo["full"] and m["month"] not in read and m["month"] in on_disk}
    listed = sorted([*kept.values(), *fresh.values()], key=lambda x: x["month"])
    if not listed:
        sys.exit("no months to list; not writing an empty layer")
    # Totals from the files themselves, so kept and fresh months add up the same way.
    files = [str(OUT / f"{x['month']}.parquet") for x in listed]
    descs = con.execute("""SELECT descriptor, sum(n) FROM read_parquet(?) GROUP BY 1 ORDER BY 2 DESC, 1""",
                        [files]).fetchall()
    placed = con.execute("""SELECT sum(n) FILTER (WHERE borough <> ''), sum(n) FROM read_parquet(?)""",
                         [files]).fetchone()

    sv = man["sources"]["service_requests"]
    meta = {
        "through": through,
        "first_month": listed[0]["month"],
        "last_month": listed[-1]["month"],
        "complaints": int(placed[1]),
        "complaints_in_a_borough": int(placed[0]),
        "months": listed,
        "descriptors": [{"descriptor": d, "complaints": int(n)} for d, n in descs],
        "source": {
            "dataset": sv["name"], "id": sv["id"], "url": sv["url"],
            "publisher": "NYC 311, via NYC Open Data",
            "via": "BoardStat (BetaNYC)", "via_url": "https://www.beta.nyc/boardstat/",
            "boardstat_generated_at": man["generated_at"],
            "city_rows_updated_at": sv.get("rowsUpdatedAt_iso"),
            "license": man.get("license", {}).get("attribution"),
        },
        "build": {
            "fingerprint": fp,
            "full_read_at": (dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds") if todo["full"]
                             else (saved or {}).get("build", {}).get("full_read_at")),
            "read": {"full": todo["full"], "months": "all" if todo["full"] else read, "why": todo["why"],
                     "megabytes": round(got / 1e6, 1) if got is not None else None},
        },
        "modified": "BetaNYC kept complaint type Illegal Parking only, January 2020 through the "
                    "newest crash date, rounded each point to about 1 meter, counted complaints per "
                    "point, month and type, and placed each point in the crash map's own boundaries.",
    }
    (OUT / "meta.json").write_text(json.dumps(meta, indent=2))
    total = sum(x["bytes"] for x in listed)
    print(f"wrote {len(fresh)} month(s), kept {len(kept)}; {OUT}: {len(listed)} months, {meta['complaints']:,} complaints in "
          f"{sum(x['rows'] for x in listed):,} rows, {total / 1e6:.1f} MB "
          f"(largest month {max(x['bytes'] for x in listed) / 1e3:.0f} KB)")


if __name__ == "__main__":
    main()
