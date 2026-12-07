"""Tests for the district tables from NYC Planning release 26d (Bytes of the Big Apple; #82, #84 epic): the fetcher's checks
(pipeline/fetch_boundaries.py) and the committed tables, through build.py's own assignment SQL.
Needs DuckDB.
Run: uv run --with duckdb python -m unittest pipeline/test_fetch_boundaries.py
(site/tests/pipeline.test.mjs runs it as part of `npm test`)."""
import json
import subprocess
import zipfile
import sys
import tempfile
import unittest
from pathlib import Path

import duckdb

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import fetch_boundaries as fb  # noqa: E402
import soda  # noqa: E402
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
    def test_record_says_26d_bytes(self):
        rec = json.loads((REF / "boundaries.json").read_text())
        self.assertEqual(rec["release"], "26d")
        self.assertIn("Bytes of the Big Apple", rec["publisher"])
        self.assertEqual(set(rec["layers"]), set(fb.LAYERS))
        for t, v in rec["layers"].items():
            self.assertEqual(v["url"], fb.zip_url(t, "26d"))
            self.assertTrue(v["url"].startswith("https://s-media.nyc.gov/"), v["url"])
            self.assertEqual(v["open_data"], fb.OPEN_DATA[t])

    def test_nta_boroughs_and_jia_names_recorded(self):
        rec = json.loads((REF / "boundaries.json").read_text())
        self.assertEqual(len(rec["nta_boroughs"]), 262)
        self.assertEqual(set(rec["nta_boroughs"].values()), fb.BOROUGHS)
        self.assertEqual(rec["nta_boroughs"]["Financial District-Battery Park City"], "Manhattan")
        self.assertEqual(rec["jia_names"]["164"]["name"], "Central Park")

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

    def test_points_land_in_districts(self):
        con = con_with(*[v[0] for v in BOUNDARIES.values()])
        # A real crash in Astoria (h9gi-nx95, 2026) and a point inside SD 47 (Midtown West).
        self.assertEqual(label(con, "senate", -73.9278, 40.76989), 59)
        self.assertEqual(label(con, "senate", -73.98982, 40.76718), 47)
        # The 116th Precinct (Queens): not in CHEKPEDS's table.
        self.assertEqual(label(con, "nypd_precinct", -73.75401, 40.66212), 116.0)
        self.assertEqual(label(con, "community_board", -73.99604, 40.67686), 306.0)
        # Out in the harbor: no district, left empty as before.
        self.assertIsNone(label(con, "senate", -74.05, 40.62))


def shp_zip(tmp: Path, stem: str, resed: str | None) -> Path:
    """A zip shaped like a Bytes download: <stem>_26d/<stem>.shp.xml with <resEd>."""
    z = tmp / f"{stem}.zip"
    with zipfile.ZipFile(z, "w") as f:
        f.writestr(f"{stem}_26d/{stem}.shp", b"")
        if resed is not None:
            f.writestr(f"{stem}_26d/{stem}.shp.xml", f"<metadata><resEd>{resed}</resEd></metadata>")
    return z


class Checks(unittest.TestCase):
    def test_next_release_and_urls(self):
        self.assertEqual(fb.next_release("26c"), "26d")
        self.assertEqual(fb.next_release("26d"), "27a")
        self.assertEqual(fb.zip_url("nyc_senate", "26d"),
                         "https://s-media.nyc.gov/agencies/dcp/assets/files/zip/data-tools/bytes/state-senate/nyss_26d.zip")

    def test_edition_reads_resed(self):
        with tempfile.TemporaryDirectory() as tmp:
            self.assertEqual(fb.edition(shp_zip(Path(tmp), "nyss", "26D"), "nyss"), "26d")
            self.assertIsNone(fb.edition(shp_zip(Path(tmp), "nyad", None), "nyad"))

    def test_other_release_stops(self):
        con = duckdb.connect()
        with tempfile.TemporaryDirectory() as tmp:
            with self.assertRaises(SystemExit):
                fb.load(con, "nyc_senate", shp_zip(Path(tmp), "nyss", "26C"), "26d")

    def test_release_of_open_data(self):
        self.assertEqual(fb.release_of({"description": "... Current version: 26D"}), "26d")
        self.assertIsNone(fb.release_of({"description": "no version here"}))

    def test_retry_after(self):
        self.assertEqual(soda.retry_after({"Retry-After": "7"}), 7.0)
        self.assertIsNone(soda.retry_after({}))
        self.assertEqual(soda.retry_after(fb.parse_headers("HTTP/1.1 301 Moved\r\nLocation: x\r\n\r\n"
                                                           "HTTP/2 429\r\nretry-after: 12\r\n\r\n")), 12.0)

    def test_bytes_waits_two_seconds_between_requests(self):
        now, slept = [100.0], []
        run = lambda *a, **k: subprocess.CompletedProcess(a, 0, "HTTP/2 200\r\nlast-modified: x\r\n\r\n", "")  # noqa: E731
        b = fb.Bytes(run=run, sleep=lambda s: (slept.append(s), now.__setitem__(0, now[0] + s)), clock=lambda: now[0])
        self.assertEqual(b.head("https://x/a")["status"], 200)
        now[0] += 0.5
        b.head("https://x/b")
        self.assertEqual(slept, [1.5])

    def test_check_reports_next_release(self):
        class P:
            def meta(self, ds):
                return {"description": "Current version: 26d"}

        class B:
            def head(self, url):
                return {"status": 200 if "_26d" in url else 404}
        out = fb.check("26d", B(), P())
        self.assertEqual(out["next"], "27a")
        self.assertFalse(out["newer_on_bytes"])
        self.assertEqual(out["layers"]["nyc_senate"], {"open_data": "26d", "bytes_26d": 200, "bytes_27a": 404})

    def _t(self, con, rows):
        sq = lambda x: f"ST_GeomFromText('POLYGON(({x} 40, {x + 0.01} 40, {x + 0.01} 40.01, {x} 40.01, {x} 40))')"  # noqa: E731
        con.execute("CREATE OR REPLACE TABLE t AS SELECT * FROM (VALUES "
                    + ", ".join(f"('{i}', {int(i)}, '{b}', {sq(-74 + k / 10)})" for k, (i, b) in enumerate(rows))
                    + ') v(identifier, o, "BoroName", geom)')

    def test_write_table_numeric_and_duplicates(self):
        con = duckdb.connect()
        con.execute("INSTALL spatial; LOAD spatial;")
        with tempfile.TemporaryDirectory() as tmp:
            out, fb.OUT = fb.OUT, Path(tmp)
            try:
                self._t(con, [("59", "Queens"), ("10", "Bronx"), ("47", "Manhattan")])
                self.assertEqual(fb.write_table(con, "nyc_senate"), {"features": 3})
                rows = con.execute(f"SELECT cartodb_id, identifier FROM read_csv('{tmp}/nyc_senate.csv', all_varchar=true)").fetchall()
                self.assertEqual(rows, [("1", "10"), ("2", "47"), ("3", "59")])  # numeric order, not text
                self._t(con, [("59", "Queens"), ("59", "Queens")])
                with self.assertRaises(SystemExit):
                    fb.write_table(con, "nyc_senate")
            finally:
                fb.OUT = out

    def test_nta_boroughs_stops_on_odd_borough_or_repeat(self):
        con = duckdb.connect()
        con.execute("INSTALL spatial; LOAD spatial;")
        self._t(con, [("1", "Queens"), ("2", "Brooklyn")])
        self.assertEqual(fb.nta_boroughs(con), {"1": "Queens", "2": "Brooklyn"})
        self._t(con, [("1", "Queens"), ("2", "Kings")])
        with self.assertRaises(SystemExit):
            fb.nta_boroughs(con)
        self._t(con, [("1", "Queens"), ("1", "Queens")])
        with self.assertRaises(SystemExit):
            fb.nta_boroughs(con)

    def test_jia_names(self):
        con = duckdb.connect()
        con.execute("""CREATE TABLE t AS SELECT * FROM (VALUES ('MN64', 'MN64 Central Park (JIA 64 Equivalent)'),
          ('QN80', 'QN80 John F. Kennedy International Airport (JIA 83 Approximation)'), ('MN01', 'MN01 Financial District-Tribeca (CD 1 Equivalent)'))
          v("CDTA2020", "CDTAName")""")
        got = fb.jia_names(con)
        self.assertEqual(got["164"], {"name": "Central Park", "cdta": "MN64", "match": "equivalent"})
        self.assertEqual(got["483"]["match"], "approximation")
        self.assertEqual(len(got), 2)


if __name__ == "__main__":
    unittest.main()
