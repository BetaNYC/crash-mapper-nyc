"""A New Year rehearsal: the nights around January 1, 2027, on made-up crashes, complaints and summonses, with the
real pipeline, one night after the other in one folder as the nightly job does. Asks no server for data.

  uv run --with duckdb python -m unittest -v pipeline/test_new_year.py
  uv run --with duckdb python pipeline/test_new_year.py FOLDER    only make each night's data, in FOLDER/<night>
                                                                 (site/tests/browser/new_year.py opens the page on them)
"""
import datetime as dt
import json
import os
import pathlib
import shutil
import subprocess
import sys
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor

import duckdb

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import build_stations  # noqa: E402
import fetch_summons as fs  # noqa: E402
from test_build import copy_of_the_pipeline, crash, write  # noqa: E402
from test_summons import FakePortal  # noqa: E402

D = dt.date
FIRST = D(2024, 7, 1)
# night: (the day it runs, the newest crash, NYPD's Year to Date file: when it changed and its months)
NIGHTS = {
    "dec31": (D(2026, 12, 31), D(2026, 12, 29), (1, ["2026-01", "2026-09"])),
    "jan2-none": (D(2027, 1, 2), D(2026, 12, 31), (1, ["2026-01", "2026-09"])),
    "jan2-few": (D(2027, 1, 2), D(2027, 1, 1), (1, ["2026-01", "2026-09"])),
    # Year to Date starts over, and Historic does not have 2026 yet (#136): first empty, then with 2027 only. NYPD
    # never put October to December in either file.
    "feb15": (D(2027, 2, 15), D(2027, 2, 11), (2, [])),
    "apr20": (D(2027, 4, 20), D(2027, 4, 16), (3, ["2027-01", "2027-03", "2062-01"])),  # and one typo date
}


def per_day(day: D) -> int:
    return 7 + day.day % 3 + day.month % 2


def days(first: D, last: D) -> list[D]:
    return [first + dt.timedelta(i) for i in range((last - first).days + 1)]


def crashes(first: D, last: D) -> list[dict]:
    out = []
    for day in days(first, last):
        for k in range(per_day(day)):
            i = day.toordinal() * 20 + k  # the same crash has the same id every night
            hurt = k % 4 > 0
            who = ("motorist", "pedestrians", "cyclist")[k % 3]
            out.append({**crash(i, day.year), "crash_date": f"{day}T00:00:00.000", "number_of_persons_injured": str(int(hurt)),
                        **{f"number_of_{p}_injured": str(int(hurt and p == who)) for p in ("motorist", "pedestrians", "cyclist")}})
    return out


def months(first: str, last: str) -> list[str]:
    a, b = (int(m[:4]) * 12 + int(m[5:]) - 1 for m in (first, last))
    return [f"{i // 12}-{i % 12 + 1:02d}" for i in range(a, b + 1)]


def boardstat(folder: pathlib.Path, last: D) -> None:
    """BoardStat's published files, as build_parking.py reads them: three complaints a day."""
    (folder / "agg").mkdir(parents=True, exist_ok=True)
    con = duckdb.connect()
    con.execute(f"""CREATE OR REPLACE TABLE c AS SELECT 40.6 + (k * 0.031) + (dayofyear(d) % 20) * 0.004 AS latitude, -73.98 + k * 0.02 AS longitude,
        d + INTERVAL 9 HOUR AS created_date, ['Blocked Hydrant', 'Double Parked Blocking Traffic', 'Blocked Sidewalk'][k + 1] AS descriptor,
        'Illegal Parking' AS complaint_type, (k + 1) || ' MAIN STREET' AS incident_address
        FROM range(TIMESTAMP '{FIRST}', TIMESTAMP '{last + dt.timedelta(1)}', INTERVAL 1 DAY) t(d), range(3) r(k)""")
    con.execute(f"COPY c TO '{folder}/cd.parquet'")
    con.execute(f"""COPY (SELECT strftime(created_date, '%Y-%m') AS year_month, '101' AS geo_id, count(*) AS n, 'cd' AS geo_kind, complaint_type
        FROM c GROUP BY ALL) TO '{folder}/agg/month_type.parquet'""")
    (folder / "manifest.json").write_text(json.dumps({"generated_at": f"{last}T06:00:00", "districts": {"cd": [{"file": "cd.parquet"}]},
        "sources": {"service_requests": {"name": "311 Service Requests", "id": "erm2-nwe9", "url": "https://data.cityofnewyork.us/d/erm2-nwe9"}}}))


def summonses(names: list[str]) -> dict[str, list]:
    return {m: [[40.6 + 0.004 * i, -73.98 + 0.002 * i, ["CAR/SUV", "BIKE", "EBIKE"][i % 3], "VTL", "1111D1C", 1 + i % 4] for i in range(1 if m > "2030" else 40)] for m in names}


def rehearse(root: pathlib.Path, out: pathlib.Path) -> dict[str, dict]:
    """Every night in turn, like data.yml. {night: {the scripts that stopped: what they said}}"""
    copy_of_the_pipeline(root)
    site, raw = root / "site/static/data", root / "data/raw"

    def run(script: str, *args) -> str:
        r = subprocess.run([sys.executable, f"pipeline/{script}", *map(str, args)], cwd=root, capture_output=True, text=True)
        return "" if r.returncode == 0 else (r.stderr or r.stdout)[-900:]
    write(raw / "old.csv", crashes(FIRST, D(2026, 6, 30)))
    (raw / "history").mkdir()
    duckdb.sql(f"COPY (SELECT * FROM read_csv('{raw}/old.csv', all_varchar=true)) TO '{raw}/history/crashes-history.parquet'")
    fs.fetch(FakePortal(summonses(months("2024-07", "2025-12")), fs.DATASETS[fs.HIST]), fs.HIST, raw=raw / "summons", today="2026-12")
    said, last = {}, None
    for night, (today, newest, (changed, ytd)) in NIGHTS.items():
        write(raw / "crashes/part-000.csv", crashes(D(2026, 7, 1), newest))
        boardstat(root / "boardstat", newest)
        names = [*months(*ytd[:2]), *ytd[2:]] if ytd else []
        fs.fetch(FakePortal(summonses(names), fs.DATASETS[fs.YTD], rows_updated=changed), fs.YTD, raw=raw / "summons", today=f"{today:%Y-%m}")
        bad = {"build.py": run("build.py")}
        with ThreadPoolExecutor(2) as pool:  # these two do not wait for each other
            bad["build_parking.py"], bad["build_summons.py"] = pool.map(lambda a: run(*a), [("build_parking.py", "--source", root / "boardstat"), ("build_summons.py", f"{today:%Y-%m}")])
        if not (site / "addresses.parquet").exists():
            duckdb.sql(f"""COPY (SELECT 'BROADWAY' AS skey, '250' AS num, '1' AS boro, '250 BROADWAY' AS label, '10007' AS zip, -74.007 AS lon, 40.713 AS lat,
                'Manhattan' AS borough, 101 AS community_board, 1 AS city_council) TO '{site}/addresses.parquet'""")
            (site / "context").mkdir()
            (site / "context/station_houses.geojson").write_text(json.dumps(build_stations.features(json.loads(build_stations.REF.read_text()))))
        # check_data.py: whole, and no month lost or thin beside the night before (scripts/data_store.sh)
        for s, a in (("build_packs.py", []), ("check_no_plates.py", []), ("check_data.py", [last] if last else [])):
            bad[s] = run(s, site, *a)
        said[night] = {s: b for s, b in bad.items() if b}
        last = shutil.copytree(site, out / night)
    return said


class NewYear(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = pathlib.Path(tempfile.mkdtemp(prefix="new-year-"))
        cls.said = rehearse(cls.tmp / "root", cls.tmp / "out")

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(cls.tmp, ignore_errors=True)

    def read(self, night: str, name: str) -> dict:
        data = self.tmp / "out" / night
        return json.loads((data / "packs" / json.loads((data / "meta.json").read_text())["build"] / name).read_text())

    def test_every_night_is_built_and_kept(self):
        self.assertEqual(self.said, {night: {} for night in NIGHTS})

    def test_every_month_has_its_crashes(self):
        for night, (_, newest, _) in NIGHTS.items():
            want = {}
            for day in days(FIRST, newest):
                want[f"{day:%Y-%m}"] = want.get(f"{day:%Y-%m}", 0) + per_day(day)
            t = self.read(night, "totals/citywide.json")
            got, names = {}, months(t["from"], f"{newest:%Y-%m}")
            for m, n in zip(t["month"], t["crashes"]):
                got[names[m]] = got.get(names[m], 0) + n
            self.assertEqual(got, want, night)
            size = self.read(night, "index.json")["size"]
            for source in ("hurt", "none"):
                self.assertEqual(sorted(size[source]["m"]), sorted(want), f"{night} {source}")
            self.assertEqual(self.read(night, "parking/meta.json")["last_month"], f"{newest:%Y-%m}", night)

    def test_summonses_when_year_to_date_starts_over(self):
        last_year = months("2024-07", "2026-09")
        for night, has, gone in (("jan2-few", last_year, []), ("feb15", last_year, []),
                                 ("apr20", [*last_year, "2027-01", "2027-02", "2027-03"], ["2026-10", "2026-11", "2026-12"])):
            meta = self.read(night, "summons/meta.json")
            self.assertEqual(([m["month"] for m in meta["months"]], meta["not_published"]), (has, gone), night)


if __name__ == "__main__":
    if len(sys.argv) > 1 and os.path.isdir(sys.argv[1]):
        with tempfile.TemporaryDirectory(prefix="new-year-") as t:
            for n, b in rehearse(pathlib.Path(t) / "root", pathlib.Path(sys.argv[1]).resolve()).items():
                print(n, "went well" if not b else json.dumps(b, indent=1))
    else:
        unittest.main()
