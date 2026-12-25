# /// script
# requires-python = ">=3.11"
# dependencies = ["duckdb>=1.1"]
# ///
"""
Rebuild Crash Mapper's crashes table (CARTO: chekpeds.crashes_all_prod_v2) from
NYC Open Data, with DuckDB instead of CARTO.

Every column, its name, its order and its meaning follow the CARTO table and
the nightly job that fills it (GreenInfo-Network/nyc-crash-mapper-etl-script,
main.py). Each step below names the main.py function it ports.

Inputs
  data/raw/crashes/part-*.csv        Motor Vehicle Collisions - Crashes (h9gi-nx95), recent (nightly)
  data/raw/history/crashes-history.parquet   the same dataset, 2012-07-01 to the history cutoff
                                     (pipeline/pack_history.py; optional, a GitHub Release in CI)
  data/reference/boundaries_wkb/*.csv boundary tables: the districts from NYC Planning's release
                                     (Bytes of the Big Apple, pipeline/fetch_boundaries.py, #82; boundaries.json
                                     says which); boroughs and the vehicle table from the CARTO account
  data/reference/vehicletype_crosswalk_prod.csv   vehicle alias table, same source

Output
  data/crashes_all_prod_v2.parquet   the full table, 117 columns
  site/static/data/...               files the web app reads
"""
import json
import pathlib
import sys

import duckdb

ROOT = pathlib.Path(__file__).resolve().parent.parent
RAW = ROOT / "data/raw/crashes"
HISTORY = ROOT / "data/raw/history/crashes-history.parquet"
REF = ROOT / "data/reference"
OUT = ROOT / "data"
SITE = ROOT / "site/static/data"

BOUNDARIES = {
    # crash column : (boundary table, SQL cast of identifier to the CARTO column type)
    "city_council": ("nyc_city_council", "CAST(identifier AS VARCHAR)"),  # text
    "community_board": ("nyc_community_board", "CAST(identifier AS DOUBLE)"),  # float8
    "neighborhood": ("nyc_neighborhood", "CAST(identifier AS VARCHAR)"),  # text
    "nypd_precinct": ("nyc_nypd_precinct", "CAST(identifier AS DOUBLE)"),  # float8
    "senate": ("nyc_senate", "CAST(identifier AS INTEGER)"),  # int4
    "assembly": ("nyc_assembly", "CAST(identifier AS VARCHAR)"),  # text
}

# hasvehicle_<x> column : crashmapper_vehicletype in the crosswalk (main.py main())
VEHICLES = {
    "scooter": "E-BIKE-SCOOT",
    "suv": "SUV",
    "car": "CAR",
    "other": "OTHER",
    "truck": "TRUCK",
    "motorcycle": "MOTORCYCLE-MOPED",
    "bicycle": "BICYCLE",
    "busvan": "BUS-VAN",
}
PEOPLE = ["cyclist", "motorist", "pedestrian", "persons"]
HARMS = ["injured", "killed"]
BY = [  # suffix, condition (update_blame_allocations, third statement)
    ("bybike", "bike_blame AND hasvehicle_bicycle"),
    ("byscooter", "bike_blame AND hasvehicle_scooter"),
    ("bymotorcycle", "hasvehicle_motorcycle"),
    ("bybusvan", "hasvehicle_busvan"),
    ("bycar", "hasvehicle_car"),
    ("bysuv", "hasvehicle_suv"),
    ("bytruck", "hasvehicle_truck"),
    ("byother", "hasvehicle_other_unspecified"),
]


def pg_array(prefix_cols: list[str]) -> str:
    """format_string_for_postgres_array(): split each field on commas, strip,
    drop apostrophes, skip blanks, keep order."""
    parts = []
    for c in prefix_cols:
        parts.append(
            f"list_filter(list_transform(string_split(coalesce({c}, ''), ','),"
            f" lambda x: trim(replace(x, '''', ''))), lambda x: x <> '')"
        )
    return "flatten([" + ", ".join(parts) + "])"


def assign_sql(points: str, tbl: str, cast: str) -> str:
    """One district per point (socrata_id, v): inside a polygon first, then on its line; on a tie
    the lowest cartodb_id. Shared with the tests (pipeline/test_fetch_boundaries.py)."""
    return f"""
        SELECT c.socrata_id,
          arg_min({cast}, [CASE WHEN ST_Within(c.the_geom, t.geom) THEN 0 ELSE 1 END, t.cartodb_id]) AS v
        FROM {points} c JOIN {tbl} t ON ST_Intersects(c.the_geom, t.geom) GROUP BY 1"""


def write_ix_areas(con: duckdb.DuckDBPyConnection, ix: dict) -> None:
    """The top 20 per area of the other boundary types (#123): ix_<type>.json, one per type, read by
    the Rank page only when that type is picked. The same shape as ix_cd.json."""
    path = REF / "boundaries_wkb" / "nyc_highcrash_intersections_areas.csv"
    cols = ["name", "crashcount", "persons_injured", "persons_killed", "pedestrians_injured", "pedestrians_killed",
            "cyclists_injured", "cyclists_killed", "motorists_injured", "motorists_killed"]
    by: dict[str, dict[str, list]] = {}
    for geo, area, *vals in con.execute(f"""
            SELECT geo, area, {', '.join(cols)} FROM read_csv('{path}', types = {{'area': 'VARCHAR'}})
            ORDER BY geo, area, area_rank""").fetchall():
        by.setdefault(geo, {}).setdefault(area, []).append(vals)
    for geo, boards in by.items():
        (SITE / f"ix_{geo}.json").write_text(json.dumps({
            **{k: ix[k] for k in ("window_start", "window_end", "built", "lion_release")},
            "cols": cols, "boards": boards}, separators=(",", ":")))
    print(f"wrote {SITE}/ix_<type>.json for {', '.join(by)}")


def write_fast_months(con: duckdb.DuckDBPyConnection, src_sql: str, n_months: int = 3) -> list[str]:
    """Write compact dictionary-encoded JSON files for the latest `n_months` months (data/months/YYYY-MM.json),
    so the default single-month map view — and every filter on that month — runs in pure JS (fastmap.js)
    without downloading DuckDB-WASM (~7.8 MB) or a full-year Parquet file (~3.7 MB)."""
    months = [r[0] for r in con.execute(f"""
        SELECT DISTINCT year || '-' || LPAD(CAST(month AS VARCHAR), 2, '0') AS ym
        FROM ({src_sql}) ORDER BY ym DESC LIMIT {n_months}
    """).fetchall()]
    months.sort()
    mdir = SITE / "months"
    mdir.mkdir(parents=True, exist_ok=True)
    for ym in months:
        y, m = int(ym[:4]), int(ym[5:7])
        rows = con.execute(f"""
            SELECT latitude, longitude, on_street_name, cross_street_name,
              number_of_persons_injured, number_of_persons_killed,
              number_of_pedestrian_injured, number_of_pedestrian_killed,
              number_of_cyclist_injured, number_of_cyclist_killed,
              number_of_motorist_injured, number_of_motorist_killed,
              contributing_factor,
              borough, CAST(community_board AS INTEGER), city_council, neighborhood,
              CAST(nypd_precinct AS INTEGER), assembly, senate, intersections,
              (hasvehicle_car::INT | (hasvehicle_truck::INT<<1) | (hasvehicle_motorcycle::INT<<2) |
               (hasvehicle_bicycle::INT<<3) | (hasvehicle_suv::INT<<4) | (hasvehicle_busvan::INT<<5) |
               (hasvehicle_scooter::INT<<6) | (hasvehicle_other::INT<<7)) AS vmask,
              has_geom
            FROM ({src_sql}) WHERE year = {y} AND month = {m}
        """).fetchall()
        streets: dict[str, int] = {}
        factors: dict[str, int] = {}
        boros: dict[str, int] = {}
        ntas: dict[str, int] = {}
        ixs: dict[str, int] = {}
        s_idx = lambda s: -1 if not s else streets.setdefault(s, len(streets))
        f_idx = lambda s: factors.setdefault(s, len(factors))
        b_idx = lambda s: -1 if not s else boros.setdefault(s, len(boros))
        n_idx = lambda s: -1 if not s else ntas.setdefault(s, len(ntas))
        i_idx = lambda s: ixs.setdefault(s, len(ixs))
        compact = []
        for r in rows:
            lat, lon, on_s, cr_s, pi, pk, pedi, pedk, cyci, cyck, moti, motk, cf, boro, cb, cc, nta, pct, asm, sen, ix_list, vmask, hg = r
            compact.append([
                lat, lon, s_idx(on_s), s_idx(cr_s),
                pi, pk, pedi, pedk, cyci, cyck, moti, motk,
                [f_idx(x) for x in (cf or [])],
                b_idx(boro), cb, cc, n_idx(nta), pct, asm, sen,
                [i_idx(x) for x in ix_list] if ix_list else None,
                vmask, 1 if hg else 0,
            ])
        (mdir / f"{ym}.json").write_text(json.dumps({
            "month": ym,
            "streets": list(streets.keys()),
            "factors": list(factors.keys()),
            "boros": list(boros.keys()),
            "ntas": list(ntas.keys()),
            "ixs": list(ixs.keys()),
            "rows": compact,
        }, separators=(",", ":")))
    print(f"wrote {mdir}/<YYYY-MM>.json for {', '.join(months)}")
    return months


def write_ix_all(con: duckdb.DuckDBPyConnection, ix: dict) -> None:
    """Every place with a counted crash, worst first (#124): ix_all.json, read by the Rank page only
    when somebody has drawn an area. The site picks the ones whose corner is inside the shape."""
    path = REF / "boundaries_wkb" / "nyc_highcrash_intersections_all.csv"
    cols = ["name", "crashcount", "persons_injured", "persons_killed", "pedestrians_injured", "pedestrians_killed",
            "cyclists_injured", "cyclists_killed", "motorists_injured", "motorists_killed", "lon", "lat"]
    # the CSV is in rank order; the row number keeps it that way
    rows = con.execute(f"SELECT {', '.join(cols)} FROM (SELECT *, row_number() OVER () AS rn FROM read_csv('{path}', parallel = false)) ORDER BY rn").fetchall()
    (SITE / "ix_all.json").write_text(json.dumps({
        **{k: ix[k] for k in ("window_start", "window_end", "built", "lion_release")},
        "cols": cols, "rows": rows}, separators=(",", ":")))
    print(f"wrote {SITE}/ix_all.json: {len(rows)} places")


def main() -> None:
    files = sorted(RAW.glob("part-*.csv"))
    if not files:
        sys.exit(f"no raw files in {RAW}; run pipeline/fetch_crashes.py first")
    con = duckdb.connect()
    con.execute("INSTALL spatial; LOAD spatial;")

    # ---- raw SODA rows, all text, like the JSON the nightly job reads
    # The full history (2012 on) plus the nightly pull. A crash in both keeps the nightly copy,
    # since NYPD sometimes revises a crash after the fact.
    src = "SELECT *, 1 AS _src FROM read_csv(?, all_varchar=true, header=true)"
    args = [[str(f) for f in files]]
    if HISTORY.exists():
        src = f"SELECT *, 0 AS _src FROM read_parquet('{HISTORY}') UNION ALL BY NAME " + src
        print(f"history: {HISTORY.name}")
    else:
        print("history: none (recent years only)")
    con.execute(f"""CREATE TABLE raw AS SELECT * EXCLUDE (_src) FROM ({src})
        QUALIFY row_number() OVER (PARTITION BY collision_id ORDER BY _src DESC) = 1""", args)
    n_raw = con.execute("SELECT count(*), count(DISTINCT collision_id) FROM raw").fetchone()
    print(f"raw rows {n_raw[0]:,} (distinct collision_id {n_raw[1]:,})")

    # ---- boundary tables, in the shape CARTO held them (districts: NYC Planning, fetch_boundaries.py)
    for t in ["nyc_borough", "nyc_highcrash_intersections", *[v[0] for v in BOUNDARIES.values()]]:
        # Full-precision WKB from CARTO's SQL API (its GeoJSON export rounds to 6 decimals,
        # which moved points onto district lines and changed ~0.5% of senate assignments).
        con.execute(f"""CREATE TABLE {t} AS
          SELECT * EXCLUDE (the_geom, cartodb_id), CAST(cartodb_id AS INTEGER) AS cartodb_id,
                 ST_GeomFromHEXEWKB(the_geom) AS geom
          FROM read_csv('{REF / 'boundaries_wkb' / (t + '.csv')}', all_varchar=true)""")
    con.execute(
        f"CREATE TABLE crosswalk AS SELECT * FROM read_csv('{REF / 'vehicletype_crosswalk_prod.csv'}', all_varchar=true)"
    )

    blank = lambda c: f"nullif(trim({c}), '')"  # noqa: E731
    num = lambda c: f"CAST({blank(c)} AS INTEGER)"  # noqa: E731

    # ---- format_soda_response(): one row per crash
    con.execute(f"""
    CREATE TABLE c AS
    WITH r AS (
      SELECT *,
        strptime(split_part(crash_date, 'T', 1) || 'T' || crash_time, '%Y-%m-%dT%H:%M') AS dt,
        CASE WHEN {blank('latitude')} IS NOT NULL AND {blank('longitude')} IS NOT NULL
             THEN ST_Point(CAST(longitude AS DOUBLE), CAST(latitude AS DOUBLE)) END AS geom0
      FROM raw
    )
    SELECT
      CAST(1 AS INTEGER) AS crash_count,
      CAST(month(dt) AS INTEGER) AS month,
      CAST(year(dt) AS INTEGER) AS year,
      coalesce({num('number_of_persons_injured')},
        {num('number_of_motorist_injured')} + {num('number_of_cyclist_injured')} + {num('number_of_pedestrians_injured')}) AS number_of_persons_injured,
      coalesce({num('number_of_persons_killed')},
        {num('number_of_motorist_killed')} + {num('number_of_cyclist_killed')} + {num('number_of_pedestrians_killed')}) AS number_of_persons_killed,
      {num('number_of_pedestrians_injured')} AS number_of_pedestrian_injured,
      {num('number_of_pedestrians_killed')} AS number_of_pedestrian_killed,
      {num('number_of_cyclist_injured')} AS number_of_cyclist_injured,
      {num('number_of_cyclist_killed')} AS number_of_cyclist_killed,
      {num('number_of_motorist_injured')} AS number_of_motorist_injured,
      {num('number_of_motorist_killed')} AS number_of_motorist_killed,
      ''::VARCHAR AS borough,
      coalesce(trim(on_street_name), '') AS on_street_name,
      coalesce(trim(cross_street_name), '') AS cross_street_name,
      coalesce(trim(off_street_name), '') AS off_street_name,
      coalesce(zip_code, '') AS zip_code,
      collision_id AS socrata_id,
      CASE WHEN geom0 IS NOT NULL THEN CAST(latitude AS DOUBLE) END AS latitude,
      CASE WHEN geom0 IS NOT NULL THEN CAST(longitude AS DOUBLE) END AS longitude,
      dt AS date_val,
      {pg_array(['vehicle_type_code1', 'vehicle_type_code2', 'vehicle_type_code_3', 'vehicle_type_code_4', 'vehicle_type_code_5'])} AS vehicle_type,
      {pg_array([f'contributing_factor_vehicle_{i}' for i in range(1, 6)])} AS contributing_factor,
      geom0 AS the_geom
    FROM r
    """)

    # ---- filter_carto_data(): drop points outside the extent of the borough polygons
    con.execute("""
    UPDATE c SET the_geom = NULL
    WHERE the_geom IS NOT NULL AND NOT ST_Intersects(the_geom,
      (SELECT ST_Envelope(ST_Union_Agg(geom)) FROM nyc_borough))
    """)

    # ---- update_borough(): name from the polygon the point sits in
    con.execute("""
    UPDATE c SET borough = b.borough
    FROM (SELECT c2.socrata_id, arg_min(nb.borough, nb.cartodb_id) AS borough
          FROM c c2 JOIN nyc_borough nb ON ST_Intersects(c2.the_geom, nb.geom)
          GROUP BY 1) b
    WHERE c.socrata_id = b.socrata_id
    """)

    # ---- update_city_council() ... update_senate(): one column per boundary table.
    # Matching CARTO (checked row by row, see validate.py): a point inside a polygon wins; a point
    # exactly on a district line (common: lines follow streets) still counts; where two polygons
    # in CHEKPEDS's tables overlap, the one with the lowest cartodb_id wins.
    for col, (tbl, cast) in BOUNDARIES.items():
        con.execute(f"CREATE TABLE j_{col} AS {assign_sql('c', tbl, cast)}")

    # ---- update_hasvehicle(): vehicle_type && crosswalk aliases (exact text match)
    hv = ",\n".join(
        f"list_has_any(vehicle_type, (SELECT list(nyc_vehicletype) FROM crosswalk "
        f"WHERE crashmapper_vehicletype = '{alias}')) AS hasvehicle_{k}"
        for k, alias in VEHICLES.items()
    )
    joins = "\n".join(f"LEFT JOIN j_{col} USING (socrata_id)" for col in BOUNDARIES)
    picks = {col: f"j_{col}.v" for col in BOUNDARIES}
    con.execute(f"""
    CREATE TABLE d AS
    SELECT c.*,
      {picks['city_council']} AS city_council, {picks['community_board']} AS community_board,
      {picks['neighborhood']} AS neighborhood, {picks['nypd_precinct']} AS nypd_precinct,
      {picks['senate']} AS senate, {picks['assembly']} AS assembly,
      {hv}
    FROM c {joins}
    """)

    # ---- update_blame_allocations(), statement 1
    motor = "(hasvehicle_motorcycle::INT + hasvehicle_busvan::INT + hasvehicle_car::INT + hasvehicle_suv::INT + hasvehicle_truck::INT + hasvehicle_other::INT)"
    allv = f"(hasvehicle_bicycle::INT + hasvehicle_scooter::INT + {motor})"
    bike_only = f"((hasvehicle_bicycle OR hasvehicle_scooter) AND {motor} = 0)"
    con.execute(f"""
    CREATE TABLE e AS SELECT *,
      CASE WHEN {allv} = 0 THEN TRUE ELSE hasvehicle_other END AS hasvehicle_other_unspecified,
      CASE WHEN {bike_only} THEN TRUE ELSE FALSE END AS bike_blame,
      CASE WHEN {bike_only}
           THEN 1 / CAST(nullif(hasvehicle_bicycle::INT + hasvehicle_scooter::INT, 0) AS DOUBLE)
           ELSE 1 / CAST(nullif({motor} + CASE WHEN {allv} = 0 THEN 1 ELSE 0 END, 0) AS DOUBLE)
      END AS blame_factor
    FROM d
    """)

    # ---- statements 2 and 3: allocated, then per vehicle mode
    alloc = []
    for p in PEOPLE:
        for h in HARMS:
            if p == "persons":
                expr = f"blame_factor * (number_of_pedestrian_{h} + number_of_cyclist_{h} + number_of_motorist_{h})"
            else:
                expr = f"blame_factor * number_of_{p}_{h}"
            alloc.append(f"{expr} AS {p}_{h}_allocated")
    con.execute(f"CREATE TABLE f AS SELECT *, {', '.join(alloc)} FROM e")
    by = [
        f"CASE WHEN {cond} THEN {p}_{h}_allocated ELSE 0 END AS {p}_{h}_{suffix}"
        for suffix, cond in BY
        for p in PEOPLE
        for h in HARMS
    ]
    con.execute(f"CREATE TABLE g AS SELECT *, {', '.join(by)} FROM f")

    # ---- final shape: CARTO's 117 columns in CARTO's order
    cols = [
        "CAST(row_number() OVER (ORDER BY date_val, socrata_id) AS INTEGER) AS cartodb_id",
        "the_geom",
        "CASE WHEN the_geom IS NOT NULL THEN ST_Transform(the_geom, 'EPSG:4326', 'EPSG:3857', always_xy := true) END AS the_geom_webmercator",
        "crash_count", "month", "year",
        "number_of_persons_injured", "number_of_persons_killed",
        "number_of_pedestrian_injured", "number_of_pedestrian_killed",
        "number_of_cyclist_injured", "number_of_cyclist_killed",
        "number_of_motorist_injured", "number_of_motorist_killed",
        "borough", "on_street_name", "cross_street_name", "off_street_name", "zip_code",
        "socrata_id", "latitude", "longitude", "date_val", "vehicle_type", "contributing_factor",
        "CAST(NULL AS DOUBLE) AS city_council_2015",
        "community_board", "neighborhood", "nypd_precinct", "senate",
        "CAST(NULL AS INTEGER) AS assembly_2015",
        *[f"hasvehicle_{k}" for k in VEHICLES],
        "hasvehicle_other_unspecified", "blame_factor", "bike_blame",
        *[f"{p}_{h}_allocated" for p in PEOPLE for h in HARMS],
        *[f"{p}_{h}_{s}" for s, _ in BY for p in PEOPLE for h in HARMS],
        "CAST(NULL AS VARCHAR) AS businessdistrict",
        "assembly", "city_council",
    ]
    con.execute(f"CREATE TABLE crashes_all_prod_v2 AS SELECT {', '.join(cols)} FROM g ORDER BY date_val, socrata_id")

    ncols = len(con.execute("DESCRIBE crashes_all_prod_v2").fetchall())
    stats = con.execute("""
      SELECT count(*), min(date_val), max(date_val), count(the_geom),
             sum(number_of_persons_injured), sum(number_of_persons_killed)
      FROM crashes_all_prod_v2""").fetchone()
    print(f"columns {ncols} (CARTO has 117)")
    print(f"rows {stats[0]:,}  dates {stats[1]} .. {stats[2]}  mapped {stats[3]:,}  injured {stats[4]:,}  killed {stats[5]:,}")

    OUT.mkdir(parents=True, exist_ok=True)
    full = OUT / "crashes_all_prod_v2.parquet"
    con.execute(f"COPY crashes_all_prod_v2 TO '{full}' (FORMAT parquet, COMPRESSION zstd)")
    print(f"wrote {full} ({full.stat().st_size / 1e6:.1f} MB)")

    # ---- Intersection boundary (Filter by Boundary > Intersection). Not a column of the CARTO
    # table: the original joins crashes to CHEKPEDS's nyc_highcrash_intersections (500 busiest,
    # small circles) on every query. We do the join once here and keep the result for the web
    # files only, so crashes_all_prod_v2.parquet keeps exactly the CARTO columns.
    # Key as the original's: "BOROUGH, NAME|cartodb_id" (map filterByAreaSQL, chart sqlIntersection).
    # A crash inside two overlapping circles counts for both, as on the original and in the list
    # pick_intersections.py builds (#63). crash_ix_all has one row per crash and circle; crash_ix one
    # row per crash, with every circle it is in (`intersections`) for the map's filter.
    con.execute("""
      CREATE TABLE crash_ix_all AS
      SELECT c.cartodb_id, i.cartodb_id AS ix_id,
             CONCAT(UPPER(i.borough), ', ', i.name, '|', i.cartodb_id) AS intersection
      FROM crashes_all_prod_v2 c JOIN nyc_highcrash_intersections i ON ST_Within(c.the_geom, i.geom)""")
    con.execute("""
      CREATE TABLE crash_ix AS
      SELECT cartodb_id, arg_min(intersection, ix_id) AS intersection,
             list(intersection ORDER BY ix_id) AS intersections
      FROM crash_ix_all GROUP BY cartodb_id""")
    n_ix, n_pairs = con.execute('SELECT (SELECT count(*) FROM crash_ix), (SELECT count(*) FROM crash_ix_all)').fetchone()
    print(f"crashes inside a high-crash intersection: {n_ix:,} ({n_pairs - n_ix:,} also inside a second circle)")

    # ---- what the browser needs: same names, no geometry blobs (lat/lng are enough)
    SITE.mkdir(parents=True, exist_ok=True)
    web_cols = [
        "cartodb_id", "socrata_id", "date_val", "year", "month", "crash_count",
        "latitude", "longitude", "on_street_name", "cross_street_name", "borough", "zip_code",
        "number_of_persons_injured", "number_of_persons_killed",
        "number_of_pedestrian_injured", "number_of_pedestrian_killed",
        "number_of_cyclist_injured", "number_of_cyclist_killed",
        "number_of_motorist_injured", "number_of_motorist_killed",
        "vehicle_type", "contributing_factor",
        "city_council", "community_board", "neighborhood", "nypd_precinct", "senate", "assembly",
        *[f"hasvehicle_{k}" for k in VEHICLES], "hasvehicle_other_unspecified",
        "(the_geom IS NOT NULL) AS has_geom",
    ]
    # One file per year (crashes/2012.parquet ...). With the full history the single file passed
    # 90 MB; the browser now loads only the years the date filter covers (src/lib/db.js loadYears).
    web = SITE / "crashes"
    web.mkdir(exist_ok=True)  # years only grow, so each run overwrites every file it lists
    years = [r[0] for r in con.execute("SELECT DISTINCT year FROM crashes_all_prod_v2 ORDER BY 1").fetchall()]
    for y in years:
        con.execute(
            f"COPY (SELECT {', '.join(web_cols)}, ix.intersection, ix.intersections FROM crashes_all_prod_v2 "
            f"LEFT JOIN crash_ix ix USING (cartodb_id) WHERE year = {y} ORDER BY month) TO '{web / f'{y}.parquet'}' "
            "(FORMAT parquet, COMPRESSION zstd, ROW_GROUP_SIZE 100000)"
        )
    sizes = {y: (web / f"{y}.parquet").stat().st_size / 1e6 for y in years}
    print(f"wrote {web}/<year>.parquet, {len(years)} files, {sum(sizes.values()):.1f} MB "
          f"(largest {max(sizes.values()):.1f} MB)")
    fast_months = write_fast_months(
        con,
        f"SELECT {', '.join(web_cols)}, ix.intersection, ix.intersections FROM crashes_all_prod_v2 "
        f"LEFT JOIN crash_ix ix USING (cartodb_id) WHERE year >= {max(years) - 1}",
    )

    # ---- what the chart views need (Trend, Vehicle, Compare, Rank; nyc-crash-mapper-chart-view
    # common/sqlQueries.js): monthly sums per area, with the vehicle flags kept so the vehicle
    # filter still works, and the *_by<vehicle> blame columns for the Vehicle view.
    blame = [c[0] for c in con.execute("DESCRIBE crashes_all_prod_v2").fetchall() if "_by" in c[0]]
    counts = ["number_of_persons_injured", "number_of_persons_killed",
              "number_of_pedestrian_injured", "number_of_pedestrian_killed",
              "number_of_cyclist_injured", "number_of_cyclist_killed",
              "number_of_motorist_injured", "number_of_motorist_killed"]
    keys = ["year", "month", "borough", "city_council", "community_board", "neighborhood",
            "nypd_precinct", "senate", "assembly", "(the_geom IS NOT NULL) AS has_geom",
            *[f"hasvehicle_{k}" for k in VEHICLES]]
    chart = SITE / "chart.parquet"
    con.execute(
        f"""COPY (SELECT {', '.join(keys)}, COUNT(*) AS crashes,
              {', '.join(f'SUM({c})::INTEGER AS {c}' for c in counts)},
              {', '.join(f'SUM({c})::DOUBLE AS {c}' for c in blame)}
            FROM crashes_all_prod_v2 GROUP BY ALL ORDER BY year, month)
        TO '{chart}' (FORMAT parquet, COMPRESSION zstd, ROW_GROUP_SIZE 100000)"""
    )
    print(f"wrote {chart} ({chart.stat().st_size / 1e6:.1f} MB)")
    # The intersections apart: one row per crash and circle, so a crash in two circles counts for
    # both. Kept out of chart.parquet, where it would count twice in every other area's totals.
    chart_ix = SITE / "chart_ix.parquet"
    con.execute(
        f"""COPY (SELECT year, month, ix.intersection, TRUE AS has_geom, {', '.join(f'hasvehicle_{k}' for k in VEHICLES)},
              COUNT(*) AS crashes,
              {', '.join(f'SUM({c})::INTEGER AS {c}' for c in counts)},
              {', '.join(f'SUM({c})::DOUBLE AS {c}' for c in blame)}
            FROM crashes_all_prod_v2 JOIN crash_ix_all ix USING (cartodb_id) GROUP BY ALL ORDER BY year, month)
        TO '{chart_ix}' (FORMAT parquet, COMPRESSION zstd)"""
    )
    print(f"wrote {chart_ix} ({chart_ix.stat().st_size / 1e6:.2f} MB)")

    # ---- blame columns per crash, for a drawn Custom Area in the Vehicle view. The browser never
    # loads this whole; it reads only the rows of the crashes inside the drawn area.
    blame_f = SITE / "blame.parquet"
    con.execute(
        f"""COPY (SELECT cartodb_id, {', '.join(f'CAST({c} AS FLOAT) AS {c}' for c in blame)}
            FROM crashes_all_prod_v2 ORDER BY cartodb_id)
        TO '{blame_f}' (FORMAT parquet, COMPRESSION zstd, ROW_GROUP_SIZE 50000)"""
    )
    print(f"wrote {blame_f} ({blame_f.stat().st_size / 1e6:.1f} MB)")

    # boundary outlines for the Filter by Boundary panel: dissolved by identifier, like filterByAreaSQL
    bdir = SITE / "boundaries"
    bdir.mkdir(exist_ok=True)
    bnd = json.loads((REF / "boundaries_wkb" / "boundaries.json").read_text())
    nta_boro = bnd.get("nta_boroughs") or {}
    for key, tbl in [("borough", "nyc_borough"), *[(k, v[0]) for k, v in BOUNDARIES.items()]]:
        ident = "borough" if key == "borough" else "identifier"
        rows = con.execute(f"""
          WITH u AS (SELECT CAST({ident} AS VARCHAR) AS id, ST_Union_Agg(geom) AS g FROM {tbl} GROUP BY 1)
          SELECT id, ST_AsGeoJSON(ST_SimplifyPreserveTopology(g, 0.0001)), NULL
          FROM u ORDER BY 1""").fetchall()
        if key == "neighborhood":
            # Neighborhoods carry their borough, "Bay Terrace (Queens)" (#95, Data SOP rule 1): NYC
            # Planning's own BoroName for each NTA, recorded by fetch_boundaries.py. NTA names are
            # unique (fetch_boundaries.py stops if one repeats); the borough is for the reader.
            missing = [i for i, _, _ in rows if i not in nta_boro]
            if missing:
                sys.exit(f"no borough for NTA(s) {missing[:5]}; rerun pipeline/fetch_boundaries.py")
            rows = [(i, g, nta_boro[i]) for i, g, _ in rows]
        fc = {"type": "FeatureCollection", "features": [
            {"type": "Feature",
             "properties": {"identifier": i, **({"borough": b} if b else {})},
             "geometry": json.loads(g)} for i, g, b in rows]}
        (bdir / f"{key}.geojson").write_text(json.dumps(fc, separators=(",", ":")))
    rows = con.execute("""
      SELECT CONCAT(UPPER(borough), ', ', name, '|', cartodb_id), ST_AsGeoJSON(geom)
      FROM nyc_highcrash_intersections ORDER BY CAST(crashcount AS INTEGER) DESC""").fetchall()
    fc = {"type": "FeatureCollection", "features": [
        {"type": "Feature", "properties": {"identifier": i}, "geometry": json.loads(g)} for i, g in rows]}
    (bdir / "intersection.geojson").write_text(json.dumps(fc, separators=(",", ":")))
    print(f"wrote boundaries to {bdir}")

    meta = {
        "source": "NYC Open Data, Motor Vehicle Collisions - Crashes (h9gi-nx95), NYPD",
        "source_url": "https://data.cityofnewyork.us/d/h9gi-nx95",
        "min_date": str(stats[1]), "max_date": str(stats[2]), "rows": stats[0],
        "min_month": str(stats[1])[:7], "max_month": str(stats[2])[:7], "years": years,
        "fast_months": fast_months,
    }
    # The 500 intersections' own metadata, for the words about the list on the site (#65).
    ix = json.loads((REF / "boundaries_wkb" / "nyc_highcrash_intersections.json").read_text())
    meta["intersections"] = {k: ix[k] for k in ("window_start", "window_end", "built", "lion_release")}
    meta["intersections"]["corners"] = ix["circles"].split(" ")[0]  # "45,473 intersections from LION 26D"
    # The top 50 per community district (#83), for the list shown when a board is picked:
    # one small file, read only then. Rows as arrays under `cols` to keep it small.
    cd_csv = REF / "boundaries_wkb" / "nyc_highcrash_intersections_cd.csv"
    if cd_csv.exists():
        cols = ["cd_rank", "name", "crashcount", "persons_injured", "persons_killed", "pedestrians_injured",
                "pedestrians_killed", "cyclists_injured", "cyclists_killed", "motorists_injured", "motorists_killed",
                "citywide_rank", "boards", "lon", "lat"]
        rows = con.execute(f"""
          SELECT CAST(community_district AS VARCHAR), {', '.join(cols)}
          FROM read_csv('{cd_csv}') ORDER BY community_district, cd_rank""").fetchall()
        boards: dict[str, list] = {}
        for cd, *vals in rows:
            boards.setdefault(cd, []).append(vals)
        pb = ix.get("per_board", {})
        # Every area (59 districts and the Joint Interest Areas): its coverage, and for a park or
        # airport its name from NYC Planning (boundaries.json, #82), so the site can say what it is
        # and why a list is short or missing.
        names = json.loads((REF / "boundaries_wkb" / "boundaries.json").read_text()).get("jia_names", {})
        areas = {k: {**v, **({"name": names[k]["name"]} if k in names else {})} for k, v in pb.get("coverage", {}).items()}
        (SITE / "ix_cd.json").write_text(json.dumps({
            "window_start": ix["window_start"], "window_end": ix["window_end"], "built": ix["built"],
            "lion_release": ix["lion_release"], "cols": cols, "boards": boards, "areas": areas}, separators=(",", ":")))
        meta["intersections"]["per_board"] = {k: pb[k] for k in ("districts", "jias", "on_a_line") if k in pb}
        print(f"wrote {SITE / 'ix_cd.json'}: {len(rows)} rows in {len(boards)} areas (districts and Joint Interest Areas)")
    write_ix_areas(con, ix)
    write_ix_all(con, ix)
    # Which release the district lines come from, for the About page (#82): NYC Planning's own
    # files and pages for each layer, and the same layer's NYC Open Data id.
    meta["boundaries"] = {"release": bnd["release"], "publisher": bnd["publisher"],
                          "layers": {k.removeprefix("nyc_"): {f: v[f] for f in ("file", "url", "page", "open_data")}
                                     for k, v in bnd["layers"].items()}}
    (SITE / "meta.json").write_text(json.dumps(meta, indent=2))


if __name__ == "__main__":
    if "--fast-months-only" in sys.argv:
        # Build data/months/*.json from existing site/static/data/crashes/*.parquet (for local dev/benchmarks).
        con = duckdb.connect()
        pq = sorted((SITE / "crashes").glob("*.parquet"))
        if not pq:
            sys.exit(f"no parquet files in {SITE / 'crashes'}")
        src = f"SELECT * FROM read_parquet({[str(p) for p in pq[-2:]]})"
        fm = write_fast_months(con, src)
        mp = SITE / "meta.json"
        if mp.exists():
            m = json.loads(mp.read_text())
            m["fast_months"] = fm
            mp.write_text(json.dumps(m, indent=2))
    else:
        main()
