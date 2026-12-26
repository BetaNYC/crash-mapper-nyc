"""The nightly build joins the history once and keeps it (#142). The table must be the same as when every
crash is joined together, on the first night and on the next. DuckDB, through uv; asks no server for data.
Run: uv run --with duckdb python -m unittest -v pipeline/test_build_history.py"""
import csv
import pathlib
import shutil
import subprocess
import sys
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor

import duckdb

ROOT = pathlib.Path(__file__).resolve().parent.parent
COLS = ["crash_date", "crash_time", "latitude", "longitude", "on_street_name", "cross_street_name", "off_street_name", "zip_code",
        *[f"number_of_{p}_{h}" for p in ("persons", "pedestrians", "cyclist", "motorist") for h in ("injured", "killed")],
        *[f"contributing_factor_vehicle_{i}" for i in range(1, 6)], "vehicle_type_code1", "vehicle_type_code2", "vehicle_type_code_3",
        "vehicle_type_code_4", "vehicle_type_code_5", "collision_id"]


def crash(i: int, year: int, hurt: int = 1) -> dict:
    """A made-up crash; the places run from Staten Island to the Bronx, every seventh has none."""
    at = {} if i % 7 == 0 else {"latitude": str(round(40.58 + 0.0061 * (i % 50), 6)), "longitude": str(round(-74.10 + 0.0043 * (i % 50), 6))}
    return {c: "" for c in COLS} | at | {
        "crash_date": f"{year}-{i % 12 + 1:02d}-{i % 28 + 1:02d}T00:00:00.000", "crash_time": f"{i % 24}:{i % 60:02d}", "collision_id": f"id{i}",
        "on_street_name": f"STREET {i % 9}", **{c: "0" for c in COLS if c.startswith("number_of")}, "number_of_persons_injured": str(hurt),
        "number_of_motorist_injured": "1", "contributing_factor_vehicle_1": "Unspecified", "vehicle_type_code1": ["Sedan", "Bike", "Taxi", ""][i % 4], "vehicle_type_code2": ["", "Sedan"][i % 2]}


class History(unittest.TestCase):
    def test_kept_history_is_the_same_table(self):
        old = [crash(i, 2022) for i in range(60)]
        # crash 5 was revised: the nightly copy wins; crash 6 moved to a later year
        new = [crash(i, 2025) for i in range(60, 100)] + [crash(5, 2022, hurt=3), crash(6, 2025)]
        tmp = pathlib.Path(tempfile.mkdtemp(prefix="history-"))
        self.addCleanup(shutil.rmtree, tmp, ignore_errors=True)
        for name, recent, history in (("together", [*old[:5], *old[7:], *new], None), ("kept", new, old)):
            root = tmp / name
            shutil.copytree(ROOT / "pipeline", root / "pipeline", ignore=shutil.ignore_patterns("__pycache__"))
            shutil.copytree(ROOT / "data/reference", root / "data/reference")
            (root / "data/raw/crashes").mkdir(parents=True)
            for rows, f in ((recent, root / "data/raw/crashes/part-0001.csv"), (history, root / "history.csv")):
                if rows:
                    with f.open("w", newline="") as fh:
                        w = csv.DictWriter(fh, COLS)
                        w.writeheader()
                        w.writerows(rows)
            if history:
                (root / "data/raw/history").mkdir()
                duckdb.sql(f"COPY (SELECT * FROM read_csv('{root}/history.csv', all_varchar=true)) TO '{root}/data/raw/history/crashes-history.parquet'")
        run = lambda name: subprocess.run([sys.executable, "pipeline/build.py"], cwd=tmp / name, capture_output=True, text=True)  # noqa: E731
        table = lambda name: duckdb.sql(f"SELECT * FROM read_parquet('{tmp / name}/data/crashes_all_prod_v2.parquet')").fetchall()  # noqa: E731
        with ThreadPoolExecutor(2) as pool:
            together, first = pool.map(run, ("together", "kept"))
        self.assertEqual((together.returncode, first.returncode), (0, 0), together.stderr[-800:] + first.stderr[-800:])
        self.assertIn("history: joined now", first.stdout)
        want = table("together")
        self.assertEqual(len(want), 100)
        self.assertEqual(table("kept"), want, "the first night")
        again = run("kept")
        self.assertIn("history: joined before", again.stdout, again.stderr[-800:])
        self.assertEqual(table("kept"), want, "the next night")


if __name__ == "__main__":
    unittest.main()
