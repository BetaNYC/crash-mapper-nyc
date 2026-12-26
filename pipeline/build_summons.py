# /// script
# requires-python = ">=3.11"
# dependencies = ["duckdb>=1.1"]
# ///
"""
NYPD moving-violation (B) summonses, every vehicle category, for the map's "Traffic summonses
(NYPD)" layer (#84). Reads what pipeline/fetch_summons.py saved (counts per point, category, law
and code, one CSV per month) and writes one Parquet file per month for the site.

  57p3-pdcj  Moving Violation B Summons (Year to Date)   NYPD, via NYC Open Data
  bme5-7ty4  Moving Violation B Summons (Historic)       NYPD, via NYC Open Data

What BetaNYC changes (say so wherever this is shown):
- the portal counts summonses per point, vehicle category, law and code, per month; no single
  summons, and never a license plate (reg_plate_num and reg_state_cd are never downloaded);
- a month in both datasets is taken from Year to Date only (the newer one), and the historic
  copy is counted in meta.json as dropped, unless Year to Date holds less than half as many (a few
  late rows dated in an earlier year): then the historic month stays. On 2026-12-06 they did not
  overlap. Months before 2018-01 or after today (typo dates) are left out;
- when Year to Date starts over in a new year, last year's months stay from the last pull until
  Historic has them (#136; fetch_summons.py `kept`, listed in meta.json as kept_months); a month then in
  neither file is listed as not_published, and the site says so;
- points outside NYC_BOX, or at 0/0, are counted as "not on the map" and left off;
- each point is rounded to 5 decimals (about 1 m), and points within MERGE_LAT5 / MERGE_LON5 of
  each other (about 3 m north-south, 3.4 m east-west) are joined at the busiest one, as BikeStat
  does (BetaNYC/bikestat pipeline/build.py merge_points, main 5736c87), so one corner is one pile;
- each point is placed in the crash map's own boundaries (build.py's tables and rules).

NYPD's point is the block or corner the summons gives, not the exact spot: a LION 26D check
(2026-12-06) put 85% of bike-type summons points on a street corner.

chg_law_cd: "NYC" (Traffic Rules) through 2024 and "NYCTRR" from 2024 on are the same law. The
files keep NYPD's value; the site groups them (summons.js lawGroup).

Inputs
  data/raw/summons/<id>/<YYYY-MM>.csv, fetch.json   (fetch_summons.py)
  data/reference/boundaries_wkb/*.csv                (the same tables build.py uses)
Output
  site/static/data/summons/YYYY-MM.parquet   one file per month
  site/static/data/summons/meta.json         months, sizes, counts, categories, sources

Usage: uv run pipeline/build_summons.py [today, as YYYY-MM; for a rehearsal]
"""
import datetime as dt
import json
import pathlib
import sys

import duckdb

from build import BOUNDARIES, REF, SITE  # same boundary tables and rules as the crashes
from parking_months import months_between

ROOT = pathlib.Path(__file__).resolve().parent.parent
RAW = ROOT / "data/raw/summons"
OUT = SITE / "summons"
YTD, HIST = "57p3-pdcj", "bme5-7ty4"
FIRST_MONTH = "2018-01"  # the historic dataset starts here; earlier months are typo dates
PLATES = ("reg_plate_num", "reg_state_cd")
COLUMNS = ["latitude", "longitude", "veh_category", "chg_law_cd", "violation_code", "n"]
NYC_BOX = (-74.30, 40.45, -73.65, 40.95)  # BikeStat's
MERGE_LAT5, MERGE_LON5 = 3, 4  # BikeStat's: 3 m north-south, 3.4 m east-west at NYC's latitude
NYC_RULES = ("NYC", "NYCTRR")
TABLES = ["nyc_borough", "nyc_highcrash_intersections", *[v[0] for v in BOUNDARIES.values()]]


def law_group(law: str | None) -> str:
    """NYC and NYCTRR are one law (the NYC Traffic Rules); others as NYPD gives them."""
    return "NYC" if (law or "").upper() in NYC_RULES else (law or "")


def pick_months(ytd, hist) -> tuple[dict[str, str], list[str]]:
    """{month: dataset} to build, and the months in both datasets whose historic copy was dropped.
    `ytd` and `hist` are lists of months, or {month: summonses}. A month in both comes from Year to
    Date, unless it holds less than half as many as the historic copy: a Year to Date dataset can
    carry a few late rows dated in an earlier year, and those must not replace a whole historic
    month (QA, 2026-12-06). Months
    before FIRST_MONTH (typo dates) are left out."""
    yc = ytd if isinstance(ytd, dict) else {m: None for m in ytd}
    hc = hist if isinstance(hist, dict) else {m: None for m in hist}
    use = {m: HIST for m in hc if m >= FIRST_MONTH}
    dropped = []
    for m in yc:
        if m < FIRST_MONTH:
            continue
        if m in hc and yc[m] is not None and hc[m] is not None and yc[m] * 2 < hc[m]:
            continue  # the historic copy is the whole month; keep it
        if m in hc:
            dropped.append(m)
        use[m] = YTD
    return dict(sorted(use.items())), sorted(dropped)


def merge_points(points: list[tuple[int, int, int]]) -> dict[tuple[int, int], tuple[int, int]]:
    """Join map points within MERGE_LAT5/MERGE_LON5 of each other (and chains of them) into one,
    at the point with the most summonses (ties: the larger lat5, then lon5). `points` is
    (lat5, lon5, count); returns {point: kept point} for the points that move.
    BikeStat's merge_points, unchanged."""
    parent = {(a, o): (a, o) for a, o, _ in points}
    count = {(a, o): n for a, o, n in points}

    def find(k):
        while parent[k] != k:
            parent[k] = parent[parent[k]]
            k = parent[k]
        return k

    buckets: dict[tuple[int, int], list[tuple[int, int]]] = {}
    for a, o, _ in points:
        buckets.setdefault((a // (MERGE_LAT5 + 1), o // (MERGE_LON5 + 1)), []).append((a, o))
    for (ba, bo), ks in buckets.items():
        near = [k for da in (-1, 0, 1) for do in (-1, 0, 1) for k in buckets.get((ba + da, bo + do), [])]
        for k in ks:
            for m in near:
                if m != k and abs(m[0] - k[0]) <= MERGE_LAT5 and abs(m[1] - k[1]) <= MERGE_LON5:
                    parent[find(m)] = find(k)
    groups: dict[tuple[int, int], list[tuple[int, int]]] = {}
    for k in parent:
        groups.setdefault(find(k), []).append(k)
    out = {}
    for ks in groups.values():
        if len(ks) > 1:
            keep = max(ks, key=lambda k: (count[k], k))
            out.update({k: keep for k in ks if k != keep})
    return out


def read_fetch(ds: str, raw: pathlib.Path = RAW) -> dict | None:
    p = raw / ds / "fetch.json"
    return json.loads(p.read_text()) if p.exists() else None


def load_raw(con: duckdb.DuckDBPyConnection, use: dict[str, str], raw: pathlib.Path = RAW) -> None:
    """Table raw: every month's counts, with the month and the dataset it came from. Stops on a
    plate column or a header that is not fetch_summons.py's."""
    parts = []
    for m, ds in use.items():
        f = raw / ds / f"{m}.csv"
        if not f.exists():
            sys.exit(f"{f} is missing; run pipeline/fetch_summons.py")
        with f.open() as fh:
            header = fh.readline().strip().replace('"', "").split(",")
        if any(p in header for p in PLATES):
            sys.exit(f"{f} has a plate column; plates must never be downloaded (fetch_summons.py NEVER)")
        if header != COLUMNS:
            sys.exit(f"{f}: columns {header}, expected {COLUMNS}")
        parts.append(f"""SELECT *, {int(m[:4])} AS year, {int(m[5:7])} AS month, '{ds}' AS dataset
          FROM read_csv('{f}', header=true, all_varchar=true)""")
    con.execute(f"CREATE OR REPLACE TABLE raw AS {' UNION ALL '.join(parts)}")


def build(con: duckdb.DuckDBPyConnection, raw: pathlib.Path = RAW, out: pathlib.Path = OUT,
          ref: pathlib.Path = REF, today: str | None = None) -> dict:
    today = today or dt.date.today().strftime("%Y-%m")
    recs = {ds: read_fetch(ds, raw) for ds in (YTD, HIST)}
    if not recs[YTD]:
        sys.exit(f"no {raw / YTD / 'fetch.json'}; run pipeline/fetch_summons.py first")
    for rec in filter(None, recs.values()):  # typo dates: fetch_summons.py leaves them out, a pull saved before it did has them
        rec["months"] = {m: n for m, n in rec["months"].items() if m <= today}
    hist = (recs[HIST] or {}).get("months", {})
    kept = {m: n for m, n in recs[YTD].get("kept", {}).items() if hist.get(m, 0) * 2 < n}  # #136
    recs[YTD]["months"].update(kept)
    use, dropped = pick_months(recs[YTD]["months"], hist)
    load_raw(con, use, raw)
    w, s, e, n = NYC_BOX
    con.execute(f"""CREATE OR REPLACE TABLE c AS
      SELECT year, month, dataset,
        coalesce(nullif(trim(veh_category), ''), '(none)') AS veh_category,
        nullif(trim(chg_law_cd), '') AS chg_law_cd, nullif(trim(violation_code), '') AS violation_code,
        TRY_CAST(latitude AS DOUBLE) AS lat, TRY_CAST(longitude AS DOUBLE) AS lon,
        CAST(n AS INTEGER) AS n
      FROM raw""")
    con.execute(f"""ALTER TABLE c ADD COLUMN mapped BOOLEAN""")
    con.execute(f"""UPDATE c SET mapped = coalesce(lon BETWEEN {w} AND {e} AND lat BETWEEN {s} AND {n}, false)""")
    # The pages must still add up to what the portal counted, month by month.
    got = dict(con.execute("SELECT printf('%04d-%02d', year, month), sum(n) FROM c GROUP BY 1").fetchall())
    for m, ds in use.items():
        want = recs[ds]["months"][m]
        if got.get(m) != want:
            sys.exit(f"{ds} {m}: files add up to {got.get(m)}, the portal counted {want}")

    con.execute("""CREATE OR REPLACE TABLE p AS
      SELECT CAST(round(lat * 1e5) AS INTEGER) AS lat5, CAST(round(lon * 1e5) AS INTEGER) AS lon5, *
      FROM c WHERE mapped""")
    moved = merge_points(con.execute("SELECT lat5, lon5, sum(n) FROM p GROUP BY 1, 2").fetchall())
    if moved:
        con.execute("CREATE OR REPLACE TABLE mv (lat5 INTEGER, lon5 INTEGER, to_lat5 INTEGER, to_lon5 INTEGER)")
        con.executemany("INSERT INTO mv VALUES (?, ?, ?, ?)", [(*k, *v) for k, v in moved.items()])
        con.execute("""UPDATE p SET lat5 = mv.to_lat5, lon5 = mv.to_lon5 FROM mv
          WHERE p.lat5 = mv.lat5 AND p.lon5 = mv.lon5""")
    con.execute("""CREATE OR REPLACE TABLE g AS
      SELECT lat5, lon5, year, month, veh_category, chg_law_cd, violation_code, CAST(sum(n) AS INTEGER) AS n
      FROM p GROUP BY ALL""")

    # ---- boundaries: exactly as build.py places crashes and build_parking.py places complaints
    con.execute("INSTALL spatial; LOAD spatial;").fetchall()
    for t in TABLES:
        con.execute(f"""CREATE OR REPLACE TABLE {t} AS
          SELECT * EXCLUDE (the_geom, cartodb_id), CAST(cartodb_id AS INTEGER) AS cartodb_id,
                 ST_GeomFromHEXEWKB(the_geom) AS geom
          FROM read_csv('{ref / 'boundaries_wkb' / (t + '.csv')}', all_varchar=true)""")
    con.execute("CREATE OR REPLACE TABLE pts AS SELECT DISTINCT lat5, lon5, ST_Point(lon5 / 1e5, lat5 / 1e5) AS geom FROM g")
    con.execute("""DELETE FROM pts WHERE NOT ST_Intersects(geom,
      (SELECT ST_Envelope(ST_Union_Agg(geom)) FROM nyc_borough))""")
    con.execute("""CREATE OR REPLACE TABLE j_borough AS
      SELECT p.lat5, p.lon5, arg_min(b.borough, b.cartodb_id) AS v
      FROM pts p JOIN nyc_borough b ON ST_Intersects(p.geom, b.geom) GROUP BY 1, 2""")
    for col, (tbl, cast) in BOUNDARIES.items():
        con.execute(f"""CREATE OR REPLACE TABLE j_{col} AS
          SELECT p.lat5, p.lon5,
            arg_min({cast}, [CASE WHEN ST_Within(p.geom, t.geom) THEN 0 ELSE 1 END, t.cartodb_id]) AS v
          FROM pts p JOIN {tbl} t ON ST_Intersects(p.geom, t.geom) GROUP BY 1, 2""")
    con.execute("""CREATE OR REPLACE TABLE j_intersection AS
      SELECT p.lat5, p.lon5,
        arg_min(CONCAT(UPPER(i.borough), ', ', i.name, '|', i.cartodb_id), i.cartodb_id) AS v
      FROM pts p JOIN nyc_highcrash_intersections i ON ST_Within(p.geom, i.geom) GROUP BY 1, 2""")
    cols = ["borough", *BOUNDARIES, "intersection"]
    joins = "\n".join(f"LEFT JOIN j_{c} USING (lat5, lon5)" for c in cols)
    con.execute(f"""CREATE OR REPLACE TABLE web AS
      SELECT g.year, g.month, g.lat5, g.lon5, g.veh_category, g.chg_law_cd, g.violation_code, g.n,
        coalesce(j_borough.v, '') AS borough,
        {', '.join(f'j_{c}.v AS {c}' for c in BOUNDARIES)}, j_intersection.v AS intersection
      FROM g {joins}""")
    leaked = [c for (c,) in con.execute("SELECT column_name FROM (DESCRIBE web)").fetchall() if c in PLATES]
    if leaked:
        sys.exit(f"plate column(s) {leaked} in the output; never")

    # ---- one file per month, written whole and swapped in
    out.mkdir(parents=True, exist_ok=True)
    listed = []
    for y, m, k, rows in con.execute("SELECT year, month, sum(n), count(*) FROM web GROUP BY 1, 2 ORDER BY 1, 2").fetchall():
        name = f"{y}-{m:02d}"
        path, tmp = out / f"{name}.parquet", out / f".{name}.parquet.tmp"
        con.execute(f"""COPY (SELECT * EXCLUDE (year, month), year, month FROM web
            WHERE year = {y} AND month = {m} ORDER BY community_board, lon5, lat5, veh_category, chg_law_cd, violation_code)
          TO '{tmp}' (FORMAT parquet, COMPRESSION zstd)""").fetchall()
        tmp.replace(path)
        listed.append({"month": name, "summonses": int(k), "rows": int(rows), "bytes": path.stat().st_size,
                       "dataset": use[name]})
    if not listed:
        sys.exit("no months to write; not writing an empty layer")
    for old in out.glob("*.parquet"):  # months no longer in the data
        if old.stem not in {x["month"] for x in listed}:
            old.replace(out / f".{old.name}.gone")

    tot = con.execute("""SELECT sum(n), sum(n) FILTER (WHERE mapped) FROM c""").fetchone()
    cats = con.execute("""SELECT veh_category, sum(n), sum(n) FILTER (WHERE mapped) FROM c
      GROUP BY 1 ORDER BY 2 DESC, 1""").fetchall()
    years = con.execute("SELECT year, sum(n) FROM c GROUP BY 1 ORDER BY 1").fetchall()
    laws = con.execute("SELECT coalesce(chg_law_cd, ''), sum(n) FROM c GROUP BY 1 ORDER BY 2 DESC").fetchall()
    in_boro = con.execute("SELECT sum(n) FROM web WHERE borough <> ''").fetchone()[0]
    sources = [{"id": ds, "name": recs[ds]["name"], "url": recs[ds]["url"], "publisher": "NYPD, via NYC Open Data",
                "rows_updated_at": dt.datetime.fromtimestamp(recs[ds]["rowsUpdatedAt"], dt.timezone.utc).isoformat(timespec="seconds"),
                "months": [m for m, d in use.items() if d == ds], "no_date": recs[ds].get("no_date", 0)}
               for ds in (YTD, HIST) if recs[ds]]
    meta = {
        "first_month": listed[0]["month"],
        "last_month": listed[-1]["month"],
        "summonses": int(tot[0]),
        "on_map": int(tot[1] or 0),
        "not_on_map": int(tot[0] - (tot[1] or 0)),
        "in_a_borough": int(in_boro or 0),
        "points_joined": len(moved),
        "historic_months_dropped": dropped,
        "kept_months": sorted(kept),
        # between two others, and in neither of NYPD's files (after a new year, #136): build_packs.py stops at any other hole
        "not_published": [m for m in months_between(min(use), max(use)) if m not in use],
        "months": listed,
        "years": [{"year": int(y), "summonses": int(k)} for y, k in years],
        "categories": [{"category": c, "summonses": int(k), "on_map": int(m or 0)} for c, k, m in cats],
        "laws": [{"chg_law_cd": l, "group": law_group(l), "summonses": int(k)} for l, k in laws],
        "sources": sources,
        "built": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
        "modified": "BetaNYC counted summonses per point, vehicle category, law and violation code, per month "
                    "(no single summons and no license plate is downloaded), took each month from one dataset "
                    "(Year to Date when both have it, unless it has only a few late rows for that month), left off points outside New York City or at 0/0, "
                    "rounded each point to about 1 meter, joined points within about 3 meters of each other, "
                    "and placed each point in the crash map's own boundaries.",
        "point_note": "NYPD's point for the block or corner, not the exact spot.",
    }
    (out / "meta.json").write_text(json.dumps(meta, indent=2) + "\n")
    return meta


def main() -> None:
    meta = build(duckdb.connect(), today=sys.argv[1] if len(sys.argv) > 1 else None)
    size = sum(x["bytes"] for x in meta["months"])
    print(f"wrote {len(meta['months'])} months {meta['first_month']}..{meta['last_month']}: "
          f"{meta['summonses']:,} summonses ({meta['not_on_map']:,} not on the map), "
          f"{meta['points_joined']:,} points joined, {size / 1e6:.1f} MB; "
          f"historic months dropped for YTD: {meta['historic_months_dropped'] or 'none'}")


if __name__ == "__main__":
    main()
