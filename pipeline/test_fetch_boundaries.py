"""Tests for the district tables from NYC Planning release 26c (#82): the fetcher's checks
(pipeline/fetch_boundaries.py) and the committed tables, through build.py's own assignment SQL.
Needs DuckDB.
Run: uv run --with duckdb python -m unittest pipeline/test_fetch_boundaries.py
(site/tests/pipeline.test.mjs runs it as part of `npm test`)."""
import json
import sys
import tempfile
import unittest
from pathlib import Path

import duckdb

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import fetch_boundaries as fb  # noqa: E402
from build import BOUNDARIES, assign_sql  # noqa: E402

REF = HERE.parent / "data/reference/boundaries_wkb"


def con_with(*tables):
    con = duckdb.connect()
    con.execute("INSTALL spatial; LOAD spatial;")
    for t in tables:  # as build.py loads them
        con.execute(f"""CREATE TABLE {t} AS
          SELECT * EXCLUDE (the_geom, cartodb_id), CAST(cartodb_id AS INTEGER) AS cartodb_id,
                 ST_GeomFromHEXEWKB(the_geom) AS geom
          FROM read_csv('{REF / (t + '.csv')}', all_varchar=true)""")
    return con


def label(con, col, lon, lat):
    tbl, cast = BOUNDARIES[col]
    con.execute("CREATE OR REPLACE TABLE pts AS SELECT 'x' AS socrata_id, ST_Point(?, ?) AS the_geom", [lon, lat])
    rows = con.execute(assign_sql("pts", tbl, cast)).fetchall()
    return rows[0][1] if rows else None


class CommittedTables(unittest.TestCase):
    def test_record_says_26c(self):
        rec = json.loads((REF / "boundaries.json").read_text())
        self.assertEqual(rec["release"], "26c")
        self.assertEqual({k: v["dataset"] for k, v in rec["layers"].items()},
                         {t: v[0] for t, v in fb.LAYERS.items()})

    def test_senate_has_28_with_47_and_59(self):
        con = con_with("nyc_senate")
        ids = {r[0] for r in con.execute("SELECT identifier FROM nyc_senate").fetchall()}
        self.assertEqual(len(ids), 28)
        self.assertTrue({"47", "59"} <= ids)

    def test_counts_per_layer(self):
        want = {"nyc_city_council": 51, "nyc_community_board": 71, "nyc_neighborhood": 262,
                "nyc_nypd_precinct": 78, "nyc_assembly": 65}
        con = con_with(*want)
        for t, n in want.items():
            got = con.execute(f"SELECT count(*), count(DISTINCT identifier) FROM {t}").fetchone()
            self.assertEqual(got, (n, n), t)

    def test_points_land_in_new_districts(self):
        con = con_with(*[v[0] for v in BOUNDARIES.values()])
        # A real crash in Astoria (h9gi-nx95, 2026) and a point inside SD 47 (Midtown West).
        self.assertEqual(label(con, "senate", -73.9278, 40.76989), 59)
        self.assertEqual(label(con, "senate", -73.98982, 40.76718), 47)
        # The 116th Precinct (Queens): not in CHEKPEDS's table.
        self.assertEqual(label(con, "nypd_precinct", -73.75401, 40.66212), 116.0)
        self.assertEqual(label(con, "community_board", -73.99604, 40.67686), 306.0)
        # Out in the harbor: no district, left empty as before.
        self.assertIsNone(label(con, "senate", -74.05, 40.62))


class Checks(unittest.TestCase):
    META = {"name": "State Senate Districts", "description": "... clipped to the shoreline. Current version: 26c",
            "columns": [{"fieldName": "st_sen_dist"}, {"fieldName": "the_geom"}]}

    def test_release_of(self):
        self.assertEqual(fb.release_of(self.META), "26c")
        self.assertIsNone(fb.release_of({"description": "no version here"}))

    def test_other_release_stops(self):
        with self.assertRaises(SystemExit):
            fb.check_meta("nyc_senate", {**self.META, "description": "Current version: 26d"}, "26c")
        self.assertEqual(fb.check_meta("nyc_senate", self.META, "26c"), "26c")

    def test_missing_field_or_renamed_stops(self):
        with self.assertRaises(SystemExit):
            fb.check_meta("nyc_senate", {**self.META, "columns": [{"fieldName": "the_geom"}]}, "26c")
        with self.assertRaises(SystemExit):
            fb.check_meta("nyc_senate", {**self.META, "name": "Something Else"}, "26c")

    def test_retry_after(self):
        self.assertEqual(fb.retry_after({"Retry-After": "7"}), 7.0)
        self.assertIsNone(fb.retry_after({}))
        self.assertEqual(fb.retry_after(fb.parse_headers("HTTP/1.1 301 Moved\r\nLocation: x\r\n\r\n"
                                                         "HTTP/2 429\r\nretry-after: 12\r\n\r\n")), 12.0)

    def test_write_table_numeric_and_duplicates(self):
        sq = lambda x: [[[x, 40.0], [x + 0.01, 40.0], [x + 0.01, 40.01], [x, 40.01], [x, 40.0]]]  # noqa: E731
        feats = [{"type": "Feature", "properties": {"st_sen_dist": d}, "geometry": {"type": "Polygon", "coordinates": sq(-74 + i / 10)}}
                 for i, d in enumerate(["59", "10", "47"])]
        con = duckdb.connect()
        con.execute("INSTALL spatial; LOAD spatial;")
        with tempfile.TemporaryDirectory() as tmp:
            gj = Path(tmp) / "x.geojson"
            gj.write_text(json.dumps({"type": "FeatureCollection", "features": feats}))
            out, fb.OUT = fb.OUT, Path(tmp)
            try:
                self.assertEqual(fb.write_table(con, "nyc_senate", gj), {"features": 3})
                rows = con.execute(f"SELECT cartodb_id, identifier FROM read_csv('{tmp}/nyc_senate.csv', all_varchar=true)").fetchall()
                self.assertEqual(rows, [("1", "10"), ("2", "47"), ("3", "59")])  # numeric order, not text
                gj.write_text(json.dumps({"type": "FeatureCollection", "features": feats + feats[:1]}))
                with self.assertRaises(SystemExit):
                    fb.write_table(con, "nyc_senate", gj)
            finally:
                fb.OUT = out


if __name__ == "__main__":
    unittest.main()
