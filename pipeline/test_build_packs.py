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
from unittest import mock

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
        # one in December too, where the sample has none: a month that is over is never empty
        for year, month, id in ((2027, 1, 99999999), (2026, 12, 99999998)):
            duckdb.sql(f"""COPY (SELECT * REPLACE ({year} AS year, {month} AS month, TIMESTAMP '{year}-{month:02d}-01 00:20:00' AS date_val, {id} AS cartodb_id, {people})
                FROM read_parquet('{d}/crashes/2026.parquet') LIMIT 1) TO '{d}/crashes/{year}-{month:02d}.parquet'""")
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

    def test_a_month_that_is_over_with_nothing_in_it_stops_the_build(self):
        d = self.folder()

        def lose(folder: str, year: int, month: int) -> None:
            for f in (d / folder).glob("*.parquet"):
                con = duckdb.connect()
                con.execute(f"CREATE TABLE t AS SELECT * FROM read_parquet('{f}') WHERE NOT (year = {year} AND month = {month})")
                con.execute(f"COPY t TO '{f}'")
        newest = duckdb.sql(f"SELECT max(year * 12 + month - 1) FROM read_parquet('{d}/crashes/*.parquet')").fetchall()[0][0]
        lose("crashes", newest // 12, newest % 12 + 1)
        self.built(d)  # the newest month is late: a normal night
        packs = sorted((d / "packs").iterdir())
        for src, word in (("summons", "summonses"), ("parking", "complaints"), ("crashes", "")):
            kept = d.parent / f"kept-{src}"
            shutil.copytree(d / src, kept)
            lose(src, 2026, 5)
            if word:  # its list agrees with its files, as when the month never came
                meta = json.loads((d / src / "meta.json").read_text())
                (d / src / "meta.json").write_text(json.dumps({"months": [m for m in meta["months"] if m["month"] != "2026-05"]}))
            r = self.build(d)
            self.assertNotEqual(r.returncode, 0, src)
            self.assertIn(f"{src}: nothing at all in 1 month(s) that are over: 2026-05", r.stderr)
            self.assertEqual(sorted((d / "packs").iterdir()), packs, "the good packs stay")
            shutil.rmtree(d / src)
            kept.rename(d / src)

    def test_wherever_a_run_is_stopped_the_page_has_whole_packs(self):
        import build_packs
        d = self.folder()
        first = self.built(d)
        whole = sorted(f.relative_to(first) for f in first.rglob("*"))
        (d / "ix_all.json").write_text("{}")  # the next run makes another build

        class Cut(BaseException):
            pass

        def cut_at(n: int, calls: list) -> None:
            """The process ends at the nth file step of the swap."""
            def step(real):
                def go(*a, **k):
                    calls.append(real)
                    if len(calls) == n:
                        raise Cut
                    return real(*a, **k)
                return go
            with mock.patch.object(sys, "argv", ["build_packs.py", str(d)]), mock.patch.object(pathlib.Path, "rename", step(pathlib.Path.rename)), \
                    mock.patch.object(pathlib.Path, "replace", step(pathlib.Path.replace)), mock.patch.object(shutil, "rmtree", step(shutil.rmtree)):
                build_packs.main()
        cuts = 0
        for n in range(1, 30):
            try:
                cut_at(n, [])
            except Cut:
                cuts += 1
                out = d / "packs" / json.loads((d / "meta.json").read_text())["build"]
                self.assertTrue(out.exists(), f"stopped at step {n}: meta.json names packs that are gone")
                self.assertGreaterEqual(len(list(out.rglob("*"))), len(whole))
                continue
            break
        self.assertGreater(cuts, 2)
        stuck = d / ".packs-stuck"  # a stopped run's worker still writes in it: no reason to stop this one
        (stuck / "packs").mkdir(parents=True)
        stuck.chmod(0o500)
        try:
            self.built(d)
        finally:
            stuck.chmod(0o700)
        shutil.rmtree(stuck)
        self.assertEqual([p.name for p in d.glob(".packs-*")], [], "what the stopped runs left is gone")
        self.assertEqual([p.name for p in (d / "packs").iterdir()], [json.loads((d / "meta.json").read_text())["build"]])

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
