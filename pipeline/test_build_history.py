"""The nightly build joins the history once and keeps it (#142). The table must be the same as when every
crash is joined together, on the first night and on the next. DuckDB, through uv; asks no server for data.
Run: uv run --with duckdb python -m unittest -v pipeline/test_build_history.py"""
import pathlib
import shutil
import subprocess
import sys
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor

import duckdb

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from test_build import copy_of_the_pipeline, crash, write  # noqa: E402


class History(unittest.TestCase):
    def test_kept_history_is_the_same_table(self):
        old = [crash(i, 2022) for i in range(60)]
        # crash 5 was revised: the nightly copy wins; crash 6 moved to a later year
        new = [crash(i, 2025) for i in range(60, 100)] + [crash(5, 2022, hurt=3), crash(6, 2025)]
        tmp = pathlib.Path(tempfile.mkdtemp(prefix="history-"))
        self.addCleanup(shutil.rmtree, tmp, ignore_errors=True)
        for name, recent, history in (("together", [*old[:5], *old[7:], *new], None), ("kept", new, old)):
            root = tmp / name
            copy_of_the_pipeline(root)
            write(root / "data/raw/crashes/part-0001.csv", recent)
            if history:
                write(root / "history.csv", history)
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
