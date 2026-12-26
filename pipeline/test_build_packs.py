"""build_packs.py on small folders with an odd case each: the first days of January, a layer's month that is
missing, a list of intersections with no crash, a year file left from an older build.
Run: uv run --with duckdb python -m unittest -v pipeline/test_build_packs.py"""
import json
import pathlib
import shutil
import subprocess
import sys
import tempfile
import unittest

import duckdb

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "pipeline"))
import check_data  # noqa: E402
import check_no_plates  # noqa: E402
from packed import pack  # noqa: E402


class Packs(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = pathlib.Path(tempfile.mkdtemp(prefix="packs-"))
        subprocess.run([sys.executable, ROOT / "site/tests/old/fixture.py", cls.tmp / "base"], check=True)

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(cls.tmp, ignore_errors=True)

    def folder(self) -> pathlib.Path:
        to = self.tmp / self._testMethodName
        shutil.copytree(self.tmp / "base", to)
        return to

    def build(self, data: pathlib.Path) -> subprocess.CompletedProcess:
        return subprocess.run([sys.executable, ROOT / "pipeline/build_packs.py", data], capture_output=True, text=True)

    def built(self, data: pathlib.Path) -> pathlib.Path:
        r = self.build(data)
        self.assertEqual(r.returncode, 0, r.stderr[-900:])
        return data / "packs" / json.loads((data / "meta.json").read_text())["build"]

    def test_first_days_of_january(self):
        d = self.folder()
        zero = "0 AS number_of_"
        people = ", ".join(f"{zero}{p}_{h}" for p in ("persons", "pedestrian", "cyclist", "motorist") for h in ("injured", "killed"))
        duckdb.sql(f"""COPY (SELECT * REPLACE (2027 AS year, 1 AS month, TIMESTAMP '2027-01-01 00:20:00' AS date_val, 99999999 AS cartodb_id, {people})
            FROM read_parquet('{d}/crashes/2026.parquet') LIMIT 1) TO '{d}/crashes/2027.parquet'""")
        out = self.built(d)
        size = json.loads((out / "index.json").read_text())["size"]
        for source, rows in (("hurt", 0), ("hurtx", 0), ("none", 1), ("nonex", 1)):
            text = (out / source / "m/2027-01.bin").read_bytes()  # the page asks for it without looking in the list
            notes = json.loads(text[8 : 8 + int.from_bytes(text[4:8], "little")])
            self.assertEqual(next(n for name, _, n, *_ in notes["columns"] if name in ("month", "minute")), rows, source)
            self.assertEqual(size[source]["m"]["2027-01"], len(text))
        self.assertNotIn("2027", size["hurt"]["y"])

    def test_a_missing_layer_month_stops_the_build(self):
        d = self.folder()
        for src, word in (("parking", "complaints"), ("summons", "summonses")):
            meta = json.loads((d / src / "meta.json").read_text())
            (d / src / "meta.json").write_text(json.dumps({"months": [*meta["months"], {"month": "2026-12", word: 7}]}))
            r = self.build(d)
            self.assertNotEqual(r.returncode, 0)
            self.assertIn(f"{src}: its list and its files differ in 1 month(s): 2026-12", r.stderr)
            self.assertFalse((d / "packs").exists(), "nothing half built")
            (d / src / "meta.json").write_text(json.dumps(meta))

    def test_no_crash_in_any_intersection(self):
        d = self.folder()
        for f in (d / "crashes").glob("*.parquet"):
            con = duckdb.connect()
            con.execute(f"CREATE TABLE c AS SELECT * REPLACE (NULL::VARCHAR[] AS intersections) FROM read_parquet('{f}')")
            con.execute(f"COPY c TO '{f}'")
        rank = json.loads((self.built(d) / "rank/intersection.json").read_text())
        self.assertEqual((rank["ids"], rank["sums"]), ([], [[]] * 8))

    def test_a_year_file_from_an_older_build_stops_the_build(self):
        d = self.folder()
        n = duckdb.sql(f"SELECT count(*) FROM read_parquet('{d}/crashes/*.parquet')").fetchall()[0][0]
        meta = json.loads((d / "meta.json").read_text())
        (d / "meta.json").write_text(json.dumps({**meta, "rows": n - 1}))
        r = self.build(d)
        self.assertNotEqual(r.returncode, 0)
        self.assertIn(f"meta.json says {n - 1:,} crashes, the files have {n:,}", r.stderr)

    def test_the_build_name_changes_only_with_the_data(self):
        d = self.folder()
        first = self.built(d)
        self.assertEqual(self.built(d), first)
        (d / "ix_all.json").write_text("{}")
        second = self.built(d)
        self.assertNotEqual(second, first)
        self.assertFalse(first.exists())
        self.assertEqual((second / "ix_all.json").read_text(), "{}")
        self.assertTrue((second / "parking/meta.json").exists())
        n = duckdb.sql(f"SELECT count(*) FROM read_parquet('{d}/crashes/*.parquet')").fetchall()[0][0]
        (d / "meta.json").write_text(json.dumps({**json.loads((d / "meta.json").read_text()), "rows": n}))
        (d / "boundaries").mkdir()
        (d / "boundaries/borough.geojson").write_text("{}")
        self.built(d)
        self.assertEqual(check_data.problems(d), [], "what this script builds is whole")

    def test_plate_names_in_packed_and_json_files(self):
        d = self.tmp / "plates"
        d.mkdir()
        for name, text, bad in (("a.bin", pack({}, [("Plate_ID", "u8", [1])]), True), ("b.bin", pack({"x": [{"reg_state": 1}]}, []), True),
                                ("c.json", b'{"rows": [{"plates": 1}]}', True), ("d.bin", pack({"kinds": ["No plate shown"]}, [("n", "u8", [1])]), False)):
            (d / name).write_bytes(text)
            self.assertEqual(bool(check_no_plates.plate_hits(d)), bad, name)
            (d / name).unlink()


if __name__ == "__main__":
    unittest.main()
