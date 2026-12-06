# /// script
# requires-python = ">=3.11"
# dependencies = ["duckdb>=1.1"]
# ///
"""
Address lookup for the app, from the City's own address file (PAD, as normalized by
NYC Planning for GeoSearch). No geocoding service is called. Recipe and pitfalls:
betanyc-ai-workspace team/reference/nyc-address-matching.md.

Input: the PAD Parquet from pipeline/fetch_pad.py (or SLAM v2's cache), path given as the
       first argument, or found in the usual places.
Output: site/static/data/addresses.parquet, sorted by street key so the browser reads only
        the row groups it needs (HTTP range requests), never the whole file.

Each address carries the borough, community board and council district from the SAME
boundary tables the crash data uses, with the same tie rules as build.py. So tapping
"Community Board 101" filters exactly the crashes the map shows for 101.
"""
import json
import pathlib
import re
import sys

import duckdb

ROOT = pathlib.Path(__file__).resolve().parent.parent
REF = ROOT / "data/reference/boundaries_wkb"
OUT = ROOT / "site/static/data/addresses.parquet"
CANDIDATES = [
    ROOT / "data/cache/pad/pad.parquet",  # pipeline/fetch_pad.py
    pathlib.Path.home() / "Code/SLAM-v2/pipeline/.cache/pad/pad.parquet",
]

# Same rules as SLAM's normalize_address (pipeline/slam_pipeline/transform.py).
# site/src/lib/address.js has the JavaScript twin; keep the two in step.
SUFFIX = {
    "STREET": "ST", "STR": "ST", "AVENUE": "AVE", "AV": "AVE", "BOULEVARD": "BLVD",
    "PLACE": "PL", "ROAD": "RD", "DRIVE": "DR", "LANE": "LN", "PLAZA": "PLZ",
    "PARKWAY": "PKWY", "SQUARE": "SQ", "TERRACE": "TER", "COURT": "CT", "SLIP": "SLIP",
    "BROADWAY": "BROADWAY", "HIGHWAY": "HWY", "EXPRESSWAY": "EXPY",
}
DIRS = {"NORTH": "N", "SOUTH": "S", "EAST": "E", "WEST": "W"}
ORD = re.compile(r"\b(\d+)(ST|ND|RD|TH)\b")


def street_key(s: str) -> str:
    s = re.sub(r"[.,#']", " ", (s or "").upper())
    s = ORD.sub(r"\1", re.sub(r"\s+", " ", s).strip())
    return " ".join(SUFFIX.get(DIRS.get(t, t), DIRS.get(t, t)) for t in s.split(" "))


def main() -> None:
    pad = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else next((p for p in CANDIDATES if p.exists()), None)
    if not pad or not pad.exists():
        sys.exit("PAD Parquet not found. Run pipeline/fetch_pad.py first, or pass the path.")
    con = duckdb.connect()
    con.execute("INSTALL spatial; LOAD spatial;")
    con.execute(f"CREATE VIEW pad AS SELECT * FROM read_parquet('{pad}')")
    versions = [r[0] for r in con.execute("SELECT DISTINCT version FROM pad").fetchall()]
    release = json.loads((REF / "boundaries.json").read_text())["release"].lower()
    if len(versions) != 1 or (versions[0] or "").lower() != release:
        # Data SOP rule 2: an address's chips must come from the same release as the crash districts.
        sys.exit(f"PAD {pad} is release {versions}, but the district lines are {release!r}; "
                 "run pipeline/fetch_pad.py (it reads the matching release)")
    version = versions[0]

    # normalize each distinct street once (tens of thousands, not millions)
    streets = [r[0] for r in con.execute("SELECT DISTINCT street FROM pad WHERE street IS NOT NULL").fetchall()]
    con.execute("CREATE TABLE skeys (street VARCHAR, skey VARCHAR)")
    con.executemany("INSERT INTO skeys VALUES (?, ?)", [(s, street_key(s)) for s in streets])

    # one row per (street key, house number, borough); keep the shortest spelling as the label
    con.execute("""
    CREATE TABLE a AS
    SELECT k.skey, p.num, substr(p.bbl, 1, 1) AS boro,
           arg_min(p.num || ' ' || p.street, length(p.street)) AS label,
           arg_min(p.zipcode, length(p.street)) AS zip,
           arg_min(p.lon, length(p.street)) AS lon, arg_min(p.lat, length(p.street)) AS lat
    FROM pad p JOIN skeys k USING (street)
    WHERE p.lon IS NOT NULL AND p.lat IS NOT NULL AND substr(p.bbl, 1, 1) BETWEEN '1' AND '5'
    GROUP BY ALL
    """)

    # districts, once per distinct point, same rules as build.py
    con.execute("CREATE TABLE pts AS SELECT DISTINCT lon, lat, ST_Point(lon, lat) AS g FROM a")
    for t in ["nyc_borough", "nyc_community_board", "nyc_city_council"]:
        con.execute(f"""CREATE TABLE {t} AS
          SELECT * EXCLUDE (the_geom, cartodb_id), CAST(cartodb_id AS INTEGER) AS cartodb_id,
                 ST_GeomFromHEXEWKB(the_geom) AS geom
          FROM read_csv('{REF / (t + '.csv')}', all_varchar=true)""")
    for col, t, val in [("borough", "nyc_borough", "b.borough"),
                        ("community_board", "nyc_community_board", "CAST(b.identifier AS INTEGER)"),
                        ("city_council", "nyc_city_council", "CAST(b.identifier AS INTEGER)")]:
        con.execute(f"""CREATE TABLE j_{col} AS
          SELECT p.lon, p.lat,
                 arg_min({val}, [CASE WHEN ST_Within(p.g, b.geom) THEN 0 ELSE 1 END, b.cartodb_id]) AS v
          FROM pts p JOIN {t} b ON ST_Intersects(p.g, b.geom) GROUP BY ALL""")

    OUT.parent.mkdir(parents=True, exist_ok=True)
    con.execute(f"""
    COPY (
      SELECT a.skey, a.num, a.boro, a.label, a.zip, round(a.lon, 6) AS lon, round(a.lat, 6) AS lat,
             jb.v AS borough, jc.v AS community_board, jd.v AS city_council
      FROM a
      LEFT JOIN j_borough jb USING (lon, lat)
      LEFT JOIN j_community_board jc USING (lon, lat)
      LEFT JOIN j_city_council jd USING (lon, lat)
      ORDER BY a.skey, a.boro, length(a.num), a.num
    ) TO '{OUT}' (FORMAT parquet, COMPRESSION zstd, ROW_GROUP_SIZE 8192)
    """)
    n, nb = con.execute(f"SELECT count(*), count(community_board) FROM '{OUT}'").fetchone()
    (OUT.parent / "addresses.json").write_text(json.dumps({"pad_version": version, "addresses": n}))
    print(f"PAD {version}: {n:,} addresses, {nb:,} with a community board; wrote {OUT} ({OUT.stat().st_size / 1e6:.1f} MB)")


if __name__ == "__main__":
    main()
