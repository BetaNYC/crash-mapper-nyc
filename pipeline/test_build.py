"""build.py on made-up crashes. DuckDB, through uv; asks no server for crashes.
Run: uv run --with duckdb python -m unittest -v pipeline/test_build.py"""
import csv
import pathlib
import shutil
import subprocess
import sys
import tempfile
import unittest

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


def copy_of_the_pipeline(root: pathlib.Path) -> None:
    shutil.copytree(ROOT / "pipeline", root / "pipeline", ignore=shutil.ignore_patterns("__pycache__"))
    shutil.copytree(ROOT / "data/reference", root / "data/reference")
    (root / "data/raw/crashes").mkdir(parents=True)


def write(path: pathlib.Path, rows: list[dict]) -> None:
    with path.open("w", newline="") as fh:
        w = csv.DictWriter(fh, COLS)
        w.writeheader()
        w.writerows(rows)


class Years(unittest.TestCase):
    def test_a_year_whose_only_crash_moved_away_is_gone(self):
        root = pathlib.Path(tempfile.mkdtemp(prefix="years-"))
        self.addCleanup(shutil.rmtree, root, ignore_errors=True)
        copy_of_the_pipeline(root)
        for year in (2027, 2026):  # the City first says the New Year's crash was in 2027, then in 2026
            write(root / "data/raw/crashes/part-0001.csv", [*(crash(i, 2026) for i in range(12)), crash(20, year)])
            r = subprocess.run([sys.executable, "pipeline/build.py"], cwd=root, capture_output=True, text=True)
            self.assertEqual(r.returncode, 0, r.stderr[-800:])
            self.assertEqual({f.stem for f in (root / "site/static/data/crashes").glob("*.parquet")}, {"2026", str(year)})


if __name__ == "__main__":
    unittest.main()
