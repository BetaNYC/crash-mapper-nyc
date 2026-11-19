# /// script
# requires-python = ">=3.11"
# dependencies = ["duckdb>=1.1"]
# ///
"""
Refresh boundary tables that CHEKPEDS's CARTO copies have fallen behind on, straight from
the City's own files. Same sources as BetaNYC's Boundaries Map
(BetaNYC/nyc-boundaries, scripts/generate_all_bounds.py).

  city council  NYC Planning, City Council Districts (nycc, release 26c): the lines
                redrawn after the 2020 Census, in use since the 2023 elections.

Writes data/reference/boundaries_wkb/<table>.csv in the shape build.py reads
(the_geom as hex WKB in WGS 84, cartodb_id, identifier). The only change to the City's
file is the projection (NY State Plane, EPSG:2263, to WGS 84), which the web map needs.

Usage: uv run pipeline/fetch_boundaries.py
"""
import pathlib
import subprocess
import tempfile

import duckdb

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "data/reference/boundaries_wkb"

SOURCES = {
    # table: (zip url, shapefile inside the zip, identifier column)
    "nyc_city_council": (
        "https://s-media.nyc.gov/agencies/dcp/assets/files/zip/data-tools/bytes/city-council/nycc_26c.zip",
        "nycc_26c/nycc.shp",
        "CounDist",
    ),
}


def main() -> None:
    con = duckdb.connect()
    con.execute("INSTALL spatial; LOAD spatial;")
    with tempfile.TemporaryDirectory() as tmp:
        for table, (url, shp, ident) in SOURCES.items():
            z = pathlib.Path(tmp) / f"{table}.zip"
            subprocess.run(["curl", "-sfSL", "--retry", "3", "-o", str(z), url], check=True)
            out = OUT / f"{table}.csv"
            con.execute(f"""
              COPY (
                SELECT ST_AsHEXWKB(ST_Transform(geom, 'EPSG:2263', 'EPSG:4326', always_xy := true)) AS the_geom,
                       CAST(row_number() OVER (ORDER BY CAST("{ident}" AS INTEGER)) AS INTEGER) AS cartodb_id,
                       CAST(CAST("{ident}" AS INTEGER) AS VARCHAR) AS identifier
                FROM ST_Read('/vsizip/{z}/{shp}')
                ORDER BY cartodb_id
              ) TO '{out}' (HEADER, DELIMITER ',')""")
            n = con.execute(f"SELECT count(*) FROM read_csv('{out}')").fetchone()[0]
            print(f"{table}: {n} rows from {url}")


if __name__ == "__main__":
    main()
