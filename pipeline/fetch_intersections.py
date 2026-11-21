# /// script
# requires-python = ">=3.11"
# dependencies = ["duckdb>=1.1", "pyogrio>=0.10", "pyarrow>=16"]
# ///
"""
A 90-foot circle at every street intersection in the city, from NYC Planning's LION street map
(#62). Replaces the corner list behind CHEKPEDS's CARTO tables (nyc_intersections, 40,202 circles,
filter unknown), so the "most dangerous intersections" can be picked from the City's own map (#63).

Source
  NYC Department of City Planning (DCP), LION single-line street base map, release 26D
  ("Bytes of the Big Apple"): https://www.nyc.gov/content/planning/pages/resources/datasets/lion
  File: https://s-media.nyc.gov/agencies/dcp/assets/files/zip/data-tools/bytes/lion/nyclion_26d.zip
  "LION is freely available to the public." DCP makes no representation as to its accuracy or
  suitability for any purpose (node_metadata.pdf). What this script writes is modified by
  BetaNYC: filtered, named and drawn as circles. DCP's file is the official record.

What counts as an intersection (codes from DCP's lion_metadata.pdf, 26D)
  A LION node where two or more differently named streets meet, counting only segments that are
    - a street: FeatureTyp 0 street, 6 private street, C CCO street (privately owned, public use);
    - built: Status 2 constructed;
    - a roadway people can also walk along or cross: RW_TYPE 1 street, 3 bridge, 4 tunnel, plus
      "faux" segments (SegmentTyp F, RW_TYPE 12) that join a side street to a divided street's
      centerline; not RW_TYPE 2 highway or 9 ramp, not SegmentTyp E entrance/exit ramp, and not
      NonPed V ("vehicle-only, inaccessible to pedestrians"), which also catches the faux pieces
      and service ramps that join highways;
    - in the generic view: RB_Layer G or B, so a divided street is one line and its crossing one
      node, not up to four;
    - named;
    - not a bike or walking path. LION files the paths on bridges as bridge pieces (FeatureTyp 0,
      RW_TYPE 3, e.g. "WILLIAMSBURG BR BIKE AND PED PTH"), and its codes cannot tell them from the
      roadway, so these are dropped by name: BIKE, PED or PEDESTRIAN, ending in PATH, PTH, OVPS
      or OVERPASS (pedestrian overpasses).
  A node counts only if two of its pieces share no name: two pieces of one street that LION gives
  two names ("78 STREET" and "SAPPHIRE STREET") meet at a node but do not cross anything.
  Left out: railroads, shorelines, boundaries, paper (unbuilt) and demapped streets, alleys,
  walking paths, boardwalks, step streets, driveways, ferry routes, the separate carriageways of
  divided streets, and nodes where a street only bends or changes nothing but its piece (one name).
  Also left out: highways, ramps and other vehicle-only roads. With them kept (first draft of #62),
  one interchange filled several of the top places, because its ramp corners sit a few feet
  apart and count the same crashes ("CROSS ISLAND PARKWAY & HEMPSTEAD AVENUE" and two ramp
  corners, all 58 crashes, ranks 1-3), and the top 500 shared 247 places with CHEKPEDS's 500
  instead of 309. Highway service roads at street level (RW_TYPE 1, open to people walking,
  e.g. "3 AVENUE & CROSS BRONX EXPRESSWAY") are streets and stay.

Names are LION's own street names, joined with " & " in alphabetical order
("BRUCKNER BOULEVARD & LONGWOOD AVENUE"). LION can store one piece (one SegmentID) twice with
two names; 56 pieces in 26D. When one of the names is a highway exit or entrance route that runs
along a street (ET, EN, EXIT or ENTRANCE, e.g. "MAJOR DEEGAN EXPWY SB ET 3" on a piece of Exterior
Street), the name is dropped from that piece and the street's own name is kept (#79). Other
second names stay, e.g. "QUEENS MIDTOWN EXPRESSWAY SR S", a service road at street level. CHEKPEDS's names used short forms
("BRUCKNER BLVD & LONGWOOD AVE"); the map's search box reads both. The borough is LION's; a
node on a borough line takes the first borough in alphabetical order and is flagged.

Traps (BetaNYC workspace runbook platform/runbooks/nyc-lion-street-map.md, section 3)
  - Code fields are space-padded ('  1'): every comparison trims.
  - Node IDs are padded text in the lion layer and integers in the node layer: cast.
  - Some segments are true curves, which DuckDB cannot read. This script never reads segment
    shapes: corners come from the node layer (plain points), segments give only names and codes.

Output (not committed; data/cache is git-ignored)
  data/cache/lion/nyclion_<release>.zip         the download, kept so it is fetched once per release
  data/cache/lion/intersections_<release>.parquet  one row per intersection:
      node_id, name, n_streets, borough, on_borough_line, x, y (NY State Plane, EPSG:2263, feet),
      lon, lat (WGS 84), circle (90-ft circle as WKB, WGS 84), lion_release
  data/cache/lion/intersections_<release>.json  counts and the source, for the report
  data/cache/lion/release.txt                   the release used, for the rebuild workflow (#64)

Usage
  uv run pipeline/fetch_intersections.py [--release 26d | --latest] [--zip PATH] [--compare]
    --latest     use the newest release NYC Planning has posted: starting from --release, ask (HEAD
                 only, no download) for the next letter in the same year and for the next year's
                 "a", and move on while one exists. Releases are named year + letter, quarterly
                 (26D is 2026's fourth; DCP's dataset page and node_metadata.pdf).
    --zip PATH   use a LION zip already on disk instead of downloading it
    --compare    compare with CHEKPEDS's 500 (data/reference/chekpeds/nyc_highcrash_intersections.csv)
"""
import argparse
import json
import pathlib
import subprocess

import duckdb
import pyarrow as pa
import pyogrio

ROOT = pathlib.Path(__file__).resolve().parent.parent
CACHE = ROOT / "data/cache/lion"
OLD_500 = ROOT / "data/reference/chekpeds/nyc_highcrash_intersections.csv"

LION_RELEASE = "26d"  # newest release on 2026-11-20 (zip dated 2026-11-12)
LION_PAGE = "https://www.nyc.gov/content/planning/pages/resources/datasets/lion"
LION_ZIP = "https://s-media.nyc.gov/agencies/dcp/assets/files/zip/data-tools/bytes/lion/nyclion_{release}.zip"
USER_AGENT = "BetaNYC-crash-mapper/0.1 (+https://github.com/BetaNYC/crash-mapper-nyc)"
RADIUS_FT = 90  # the original circles: 89.7 ft measured on CHEKPEDS's 500, 90 by design
CARTO_CORNERS = 40202  # rows in CHEKPEDS's nyc_intersections (GreenInfo's ETL README)

SEGMENT_COLUMNS = ["SegmentID", "Street", "FeatureTyp", "Status", "RW_TYPE", "SegmentTyp", "RB_Layer", "NonPed",
                   "NodeIDFrom", "NodeIDTo", "LBoro", "RBoro"]
STREET_FILTER = """
      trim(FeatureTyp) IN ('0', '6', 'C')
  AND trim(Status) = '2'
  AND (trim(RW_TYPE) IN ('1', '3', '4') OR (trim(SegmentTyp) = 'F' AND trim(RW_TYPE) = '12'))
  AND trim(SegmentTyp) <> 'E'
  AND trim(coalesce(NonPed, '')) <> 'V'
  AND trim(RB_Layer) IN ('G', 'B')
  AND trim(coalesce(Street, '')) <> ''
  AND NOT regexp_matches(upper(trim(Street)), '\\b(BIKE|PED|PEDESTRIAN)\\b.* (PATH|PTH|OVPS|OVERPASS)$')"""
# A highway exit or entrance route's name, e.g. "MAJOR DEEGAN EXPWY SB ET 3", "VAN WYCK EXPWY SB EN
# 138 ST", "BQE EB ENTRANCE QUEENS BLVD WB", "LA GUARDIA AIRPORT EXIT" (every such name in 26D).
EXIT_NAME = r"\b(ET|EN|EXIT|ENTRANCE)\b"

# From `street` (sid, node_from, node_to, name, lboro, rboro; one row per LION record) to one row
# per corner: node_id, name, n_streets, boros (#79).
CORNERS_SQL = f"""
  WITH named AS (  -- drop an exit route's name from a piece that has another name
    SELECT s.* FROM street s
    WHERE NOT regexp_matches(s.name, '{EXIT_NAME}')
       OR NOT EXISTS (SELECT 1 FROM street o WHERE o.sid = s.sid AND NOT regexp_matches(o.name, '{EXIT_NAME}'))),
  piece AS (  -- one row per piece at each of its two ends, with all its names
    SELECT node_id, sid, list(DISTINCT name) AS names, list(lboro) || list(rboro) AS boros
    FROM (SELECT node_from AS node_id, sid, name, lboro, rboro FROM named
          UNION ALL SELECT node_to, sid, name, lboro, rboro FROM named)
    GROUP BY node_id, sid),
  crossing AS (  -- two pieces at the node that share no name
    SELECT DISTINCT a.node_id FROM piece a JOIN piece b ON a.node_id = b.node_id AND a.sid < b.sid
    WHERE NOT list_has_any(a.names, b.names))
  SELECT node_id,
         array_to_string(list_sort(list_distinct(flatten(list(names)))), ' & ') AS name,
         len(list_distinct(flatten(list(names)))) AS n_streets,
         list_sort(list_distinct(list_filter(flatten(list(boros)), lambda b: b IS NOT NULL))) AS boros
  FROM piece WHERE node_id IN (SELECT node_id FROM crossing)
  GROUP BY node_id"""


def download(release: str) -> pathlib.Path:
    """The LION zip for a release, downloaded once and kept in the cache."""
    z = CACHE / f"nyclion_{release}.zip"
    if z.exists():
        print(f"LION {release.upper()}: using {z}")
        return z
    url = LION_ZIP.format(release=release)
    part = z.with_suffix(".part")
    subprocess.run(["curl", "-sfSL", "--retry", "3", "-A", USER_AGENT, "-o", str(part), url], check=True)
    part.rename(z)
    print(f"LION {release.upper()}: downloaded {url} ({z.stat().st_size / 1e6:.0f} MB)")
    return z


def exists(release: str) -> bool:
    """HEAD request only. NYC Planning answers 200 for a posted zip and 404 otherwise (checked 2026-11-20)."""
    code = subprocess.run(["curl", "-s", "-o", "/dev/null", "-I", "-L", "-A", USER_AGENT, "-w", "%{http_code}",
                           LION_ZIP.format(release=release)], capture_output=True, text=True).stdout
    return code == "200"


def latest(release: str) -> str:
    """The newest posted release at or after `release` (e.g. 26d -> 27b)."""
    for _ in range(12):  # at most three years of quarterly releases ahead
        yy, letter = int(release[:2]), release[2]
        nxt = [f"{yy}{chr(ord(letter) + 1)}", f"{yy + 1}a"]
        found = next((r for r in nxt if exists(r)), None)
        if not found:
            return release
        release = found
    return release


def build(zip_path: pathlib.Path, release: str) -> duckdb.DuckDBPyConnection:
    gdb = f"/vsizip/{zip_path.resolve()}/lion/lion.gdb"
    _, segments = pyogrio.read_arrow(gdb, layer="lion", read_geometry=False, columns=SEGMENT_COLUMNS)
    meta, nodes = pyogrio.read_arrow(gdb, layer="node", columns=["NODEID"])
    crs = meta.get("crs") or ""
    assert crs.endswith("2263"), f"LION nodes are not in EPSG:2263 ({crs}); check the release's metadata"
    # Plain WKB bytes: newer DuckDB reads a geoarrow-tagged column as a GEOMETRY with its CRS
    # attached, older DuckDB as a BLOB. Dropping the tag makes both read the same.
    nodes = pa.table({"NODEID": nodes["NODEID"], "wkb": nodes[meta["geometry_name"] or "Shape"]})

    con = duckdb.connect()
    con.execute("INSTALL spatial; LOAD spatial;")
    con.register("segments", segments)
    con.register("nodes", nodes)
    con.execute(f"""
      CREATE TABLE street AS
      SELECT trim(SegmentID) AS sid, CAST(NodeIDFrom AS INTEGER) AS node_from, CAST(NodeIDTo AS INTEGER) AS node_to,
             upper(trim(Street)) AS name, CAST(LBoro AS VARCHAR) AS lboro, CAST(RBoro AS VARCHAR) AS rboro
      FROM segments WHERE {STREET_FILTER}""")
    con.execute(f"""
      CREATE TABLE intersections AS
      WITH corner AS ({CORNERS_SQL}),
      pt AS (
        SELECT c.*, ST_GeomFromWKB(n.wkb) AS g
        FROM corner c JOIN nodes n ON n.NODEID = c.node_id)
      SELECT node_id, name, n_streets, boros[1] AS borough, len(boros) > 1 AS on_borough_line,
             round(ST_X(g), 2) AS x, round(ST_Y(g), 2) AS y,
             ST_X(ST_Transform(g, 'EPSG:2263', 'EPSG:4326', always_xy := true)) AS lon,
             ST_Y(ST_Transform(g, 'EPSG:2263', 'EPSG:4326', always_xy := true)) AS lat,
             ST_AsWKB(ST_Transform(ST_Buffer(g, {RADIUS_FT}, 8), 'EPSG:2263', 'EPSG:4326', always_xy := true)) AS circle,
             '{release.upper()}' AS lion_release
      FROM pt ORDER BY node_id""")
    return con


def compare(con: duckdb.DuckDBPyConnection) -> dict:
    """How close is each of CHEKPEDS's 500 circle centers to one of our corners?"""
    con.execute(f"""
      CREATE TABLE old AS
      SELECT name, borough, CAST(crashcount AS INTEGER) AS crashcount,
             ST_Transform(ST_Centroid(ST_GeomFromHEXEWKB(the_geom)), 'EPSG:4326', 'EPSG:2263', always_xy := true) AS g
      FROM read_csv('{OLD_500}', all_varchar = true)""")
    con.execute("""
      CREATE TABLE near AS
      SELECT o.name AS old_name, o.borough, n.name AS new_name, n.ft
      FROM old o, LATERAL (
        SELECT i.name, ST_Distance(o.g, ST_Point(i.x, i.y)) AS ft FROM intersections i
        ORDER BY ft LIMIT 1) n""")
    total, within5, within50, within90, median, worst = con.execute("""
      SELECT (SELECT count(*) FROM old), count(*) FILTER (WHERE ft <= 5), count(*) FILTER (WHERE ft <= 50),
             count(*) FILTER (WHERE ft <= 90), round(median(ft), 1), round(max(ft), 1) FROM near""").fetchone()
    farthest = con.execute("SELECT old_name, borough, new_name, round(ft, 1) FROM near WHERE ft > 50 ORDER BY ft DESC").fetchall()
    return {"old_500": total, "within_5_ft": within5, "within_50_ft": within50, "within_90_ft": within90,
            "median_ft": median, "max_ft": worst,
            "farthest": [dict(zip(["old_name", "borough", "nearest_new_name", "ft"], r)) for r in farthest]}


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--release", default=LION_RELEASE, help="LION release, e.g. 26d")
    ap.add_argument("--latest", action="store_true", help="use the newest release posted (HEAD requests only)")
    ap.add_argument("--zip", type=pathlib.Path, help="a LION zip already on disk")
    ap.add_argument("--compare", action="store_true", help="compare with CHEKPEDS's 500")
    args = ap.parse_args()
    release = args.release.lower()
    if args.latest:
        release = latest(release)
        print(f"newest LION release: {release.upper()}")
    CACHE.mkdir(parents=True, exist_ok=True)

    con = build(args.zip or download(release), release)
    out = CACHE / f"intersections_{release}.parquet"
    con.execute(f"COPY intersections TO '{out}' (FORMAT parquet, COMPRESSION zstd)")

    n, line, by_boro = con.execute("""
      SELECT count(*), count(*) FILTER (WHERE on_borough_line),
             (SELECT map(list(borough), list(k)) FROM (SELECT borough, count(*) k FROM intersections GROUP BY 1 ORDER BY 1))
      FROM intersections""").fetchone()
    report = {
        "source": f"NYC Department of City Planning, LION single-line street base map, release {release.upper()}",
        "source_url": LION_PAGE,
        "file": LION_ZIP.format(release=release),
        "modified": "Modified by BetaNYC: filtered to built streets, named, and drawn as 90-foot circles.",
        "lion_release": release.upper(),
        "radius_ft": RADIUS_FT,
        "intersections": n,
        "on_borough_line": line,
        "by_borough": {k: v for k, v in by_boro.items()},
        "carto_nyc_intersections": CARTO_CORNERS,
    }
    if args.compare:
        report["compare_chekpeds_500"] = compare(con)
    (CACHE / f"intersections_{release}.json").write_text(json.dumps(report, indent=1) + "\n")
    (CACHE / "release.txt").write_text(release + "\n")  # for the rebuild workflow (#64)
    print(json.dumps(report, indent=1))
    print(f"wrote {out} ({out.stat().st_size / 1e6:.1f} MB)")


if __name__ == "__main__":
    main()
