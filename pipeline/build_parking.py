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

Usage: uv run pipeline/build_parking.py [--source URL_OR_DIR]
  --source  BoardStat's data folder (default https://www.beta.nyc/boardstat/data/).
            A local folder with the same layout works too, for tests.
"""
import argparse
import json
import pathlib
import sys
import time

import duckdb

from build import BOUNDARIES, REF, SITE  # same boundary tables and rules as the crashes

BOARDSTAT = "https://www.beta.nyc/boardstat/data/"
OUT = SITE / "parking"
FIRST_MONTH = "2020-01"  # BoardStat holds 311 from 2020-01-01 on


def read_manifest(con: duckdb.DuckDBPyConnection, base: str) -> dict:
    # read_text goes through httpfs for a URL and the disk for a folder, so both work the same.
    text = con.execute("SELECT content FROM read_text(?)", [base + "manifest.json"]).fetchone()[0]
    return json.loads(text)


def load_complaints(con: duckdb.DuckDBPyConnection, base: str, man: dict, through: str) -> None:
    files = [base + d["file"] for d in man["districts"]["cd"]]
    con.execute(
        """CREATE OR REPLACE TABLE ip AS
        SELECT latitude, longitude, created_date, descriptor, incident_address
        FROM read_parquet(?)
        WHERE complaint_type = 'Illegal Parking'
          AND created_date >= TIMESTAMP '2020-01-01'
          AND created_date < CAST(? AS DATE) + INTERVAL 1 DAY
          AND latitude IS NOT NULL AND longitude IS NOT NULL""",
        [files, through],
    )


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--source", default=BOARDSTAT)
    args = ap.parse_args()
    base = args.source if args.source.endswith("/") else args.source + "/"

    crash_meta = json.loads((SITE / "meta.json").read_text())
    through = crash_meta["max_date"][:10]  # newest crash, YYYY-MM-DD
    con = duckdb.connect()
    con.execute("INSTALL spatial; LOAD spatial;")
    if base.startswith("http"):
        con.execute("INSTALL httpfs; LOAD httpfs;")

    # BoardStat publishes once a night by swapping its whole data folder. A swap in the middle
    # of our range reads could mix two nights' bytes in one file, so read the manifest before
    # and after; if it changed, read everything again (twice at most, then give up loudly).
    t0 = time.time()
    for attempt in range(3):
        man = read_manifest(con, base)
        load_complaints(con, base, man, through)
        if read_manifest(con, base)["generated_at"] == man["generated_at"]:
            break
        print(f"BoardStat published a new build while we read it; reading again ({attempt + 1})")
    else:
        sys.exit("BoardStat kept changing while we read it; try again later")
    n_raw = con.execute("SELECT count(*) FROM ip").fetchone()[0]
    print(f"BoardStat build {man['generated_at']}: {n_raw:,} Illegal Parking complaints "
          f"2020-01-01..{through} in {time.time() - t0:.0f} s")
    if n_raw == 0:
        sys.exit("no Illegal Parking complaints read; not writing an empty layer")

    # ---- counts per point, month and descriptor
    con.execute("""
    CREATE TABLE g AS
    -- Points to 5 decimals (about 1 m), kept as whole numbers (degrees x 100,000): files about half
    -- the size of full doubles (measured on 2026-10: 705 KB -> 377 KB with the sort below).
    SELECT CAST(round(latitude * 1e5) AS INTEGER) AS lat5, CAST(round(longitude * 1e5) AS INTEGER) AS lon5,
      CAST(year(created_date) AS INTEGER) AS year, CAST(month(created_date) AS INTEGER) AS month,
      coalesce(descriptor, '(no description)') AS descriptor,
      CAST(count(*) AS INTEGER) AS n,
      -- the address most complaints at this point give
      mode(nullif(trim(incident_address), '')) AS addr
    FROM ip GROUP BY ALL
    """)

    # ---- boundaries: exactly as build.py places crashes (points, not complaints, to save work)
    for t in ["nyc_borough", "nyc_highcrash_intersections", *[v[0] for v in BOUNDARIES.values()]]:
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

    # ---- one file per month; each run rewrites every month it lists
    OUT.mkdir(parents=True, exist_ok=True)
    months = con.execute("""SELECT year, month, sum(n), count(*) FROM web
      GROUP BY 1, 2 ORDER BY 1, 2""").fetchall()
    listed = []
    for y, m, n, rows in months:
        name = f"{y}-{m:02d}"
        path = OUT / f"{name}.parquet"
        # sorted by community board, then place: the boundary columns then come in long runs and
        # compress to almost nothing (483 KB -> 377 KB against sorting by place alone)
        con.execute(f"""COPY (SELECT * EXCLUDE (year, month), year, month FROM web
            WHERE year = {y} AND month = {m} ORDER BY community_board, lon5, lat5, descriptor)
          TO '{path}' (FORMAT parquet, COMPRESSION zstd)""")
        listed.append({"month": name, "complaints": int(n), "rows": int(rows),
                       "bytes": path.stat().st_size})
    descs = con.execute("SELECT descriptor, sum(n) FROM web GROUP BY 1 ORDER BY 2 DESC, 1").fetchall()
    placed = con.execute("SELECT sum(n) FILTER (WHERE borough <> ''), sum(n) FROM web").fetchone()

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
        "modified": "BetaNYC kept complaint type Illegal Parking only, January 2020 through the "
                    "newest crash date, rounded each point to about 1 meter, counted complaints per "
                    "point, month and type, and placed each point in the crash map's own boundaries.",
    }
    (OUT / "meta.json").write_text(json.dumps(meta, indent=2))
    total = sum(x["bytes"] for x in listed)
    print(f"wrote {OUT}: {len(listed)} months, {meta['complaints']:,} complaints in "
          f"{sum(x['rows'] for x in listed):,} rows, {total / 1e6:.1f} MB "
          f"(largest month {max(x['bytes'] for x in listed) / 1e3:.0f} KB)")


if __name__ == "__main__":
    main()
