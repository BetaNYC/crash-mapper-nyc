"""Tests for the traffic summonses layer (#84): what fetch_summons.py asks NYC Open Data for
(never a plate, counted on the portal, pages must add up), and what build_summons.py makes of it
(YTD wins, points joined, NYC and NYCTRR one law, plates refused). Also fetch_crashes.py (#96)
and fetch_pad.py's release check. Needs DuckDB.
Run: uv run --with duckdb python -m unittest pipeline/test_summons.py
(site/tests/pipeline.test.mjs runs it as part of `npm test`)."""
import datetime as dt
import json
import sys
import tempfile
import unittest
import urllib.parse
from pathlib import Path

import duckdb

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import build_codes as bc  # noqa: E402
import build_summons as bs  # noqa: E402
import fetch_crashes as fc  # noqa: E402
import fetch_pad as fp  # noqa: E402
import fetch_summons as fs  # noqa: E402
import build_stations as st  # noqa: E402
import check_no_plates as cnp  # noqa: E402
import check_summons as cs  # noqa: E402

HEADER = '"latitude","longitude","veh_category","chg_law_cd","violation_code","n"\n'
COLS = ["summons_number", "violation_date", "reg_plate_num", "reg_state_cd", "veh_category",
        "chg_law_cd", "violation_code", "latitude", "longitude", "location_point"]


class FakePortal:
    """Answers fetch_summons.py's three kinds of request from a dict of month -> CSV rows."""

    def __init__(self, months, name, page=None, rows_updated=1):
        self.months, self.name, self.page, self.rows_updated = months, name, page, rows_updated
        self.asked = []

    def meta(self, ds):
        return {"id": ds, "name": self.name, "rowsUpdatedAt": self.rows_updated,
                "columns": [{"fieldName": c} for c in COLS] + [{"fieldName": ":@computed_region_x"}]}

    def get(self, path, params=None):
        self.asked.append((path, dict(params or {})))
        if path.endswith(".json"):  # the count per month
            return json.dumps([{"m": f"{m}-01T00:00:00.000", "n": str(sum(int(r[-1]) for r in rows))}
                               for m, rows in self.months.items()] + [{"n": "3"}]).encode()
        m = params["$where"].split("'")[1][:7]
        rows = self.months[m]
        lim = params["$limit"] if self.page is None else self.page
        part = rows[params["$offset"]:params["$offset"] + lim]
        return (HEADER + "".join(",".join(f'"{x}"' for x in r) + "\n" for r in part)).encode()


class FetchSummons(unittest.TestCase):
    def test_never_a_plate_or_point_column(self):
        self.assertFalse(fs.NEVER & set(fs.GROUP))
        q = fs.month_query("2026-09", 0)
        for bad in fs.NEVER:
            self.assertNotIn(bad, q["$select"])
            self.assertNotIn(bad, q["$group"])
        self.assertIn("count(*) AS n", q["$select"])
        self.assertEqual(q["$order"], q["$group"])  # stable paging

    def test_month_where_crosses_the_year(self):
        self.assertEqual(fs.month_where("2025-12"),
                         "violation_date >= '2025-12-01T00:00:00' AND violation_date < '2026-01-01T00:00:00'")

    def test_fetch_pages_add_up_and_resume_skips(self):
        months = {"2026-01": [[40.7, -73.9, "BIKE", "NYCTRR", "406B1", 2], [40.71, -73.91, "CAR/SUV", "VTL", "1110A", 5]],
                  "2026-02": [[40.72, -73.92, "EBIKE", "VTL", "1111D1C", 1]]}
        with tempfile.TemporaryDirectory() as tmp:
            p = FakePortal(months, fs.DATASETS[fs.YTD], page=1)
            fs.PAGE, page = 1, fs.PAGE
            try:
                rec = fs.fetch(p, fs.YTD, raw=Path(tmp))
            finally:
                fs.PAGE = page
            self.assertEqual(rec["summonses"], 8)
            self.assertEqual(rec["no_date"], 3)
            self.assertEqual(rec["months"], {"2026-01": 7, "2026-02": 1})
            text = (Path(tmp) / fs.YTD / "2026-01.csv").read_text()
            self.assertEqual(text.count('"latitude"'), 1)  # one header per month
            self.assertEqual(len(text.strip().split("\n")), 3)
            for _, q in p.asked:
                self.assertFalse(any(b in json.dumps(q) for b in ("reg_plate", "reg_state")))
            p2 = FakePortal(months, fs.DATASETS[fs.YTD])
            fs.fetch(p2, fs.YTD, raw=Path(tmp))
            self.assertEqual(len(p2.asked), 0)  # same rowsUpdatedAt: not asked again (meta is not counted)

    def test_new_year_keeps_last_year(self):
        """#136: Year to Date starts over; last year's months stay until Historic has them."""
        row = lambda n: [[40.67686, -73.99604, "BIKE", "NYCTRR", "406B1", n]]  # noqa: E731
        with tempfile.TemporaryDirectory() as tmp:
            raw, out, name = Path(tmp) / "raw", Path(tmp) / "out", fs.DATASETS[fs.YTD]
            fs.fetch(FakePortal({"2026-11": row(50), "2026-12": row(60)}, name, rows_updated=1), fs.YTD, raw=raw, today="2027-03")
            # The new file: January, and 2 late rows dated last December.
            fs.fetch(FakePortal({"2026-12": row(2), "2027-01": row(9)}, name, rows_updated=2), fs.YTD, raw=raw, today="2027-03")
            # The next one, still before Historic: they are kept again, and a corrected January is NYPD's.
            rec = fs.fetch(FakePortal({"2027-01": row(3), "2027-02": row(8)}, name, rows_updated=3), fs.YTD, raw=raw, today="2027-03")
            self.assertEqual((rec["months"], rec["kept"]), ({"2027-01": 3, "2027-02": 8}, {"2026-11": 50, "2026-12": 60}))
            meta = bs.build(duckdb.connect(), raw=raw, out=out, today="2027-03")
            self.assertEqual([(m["month"], m["summonses"]) for m in meta["months"]],
                             [("2026-11", 50), ("2026-12", 60), ("2027-01", 3), ("2027-02", 8)])
            self.assertEqual(meta["kept_months"], ["2026-11", "2026-12"])
            # Historic gets the year: its months win.
            write_raw(raw, bs.HIST, {"2026-11": row(51), "2026-12": row(61)}, fs.DATASETS[fs.HIST])
            meta = bs.build(duckdb.connect(), raw=raw, out=out, today="2027-03")
            self.assertEqual([m["summonses"] for m in meta["months"]], [51, 61, 3, 8])
            self.assertEqual(meta["kept_months"], [])

    def test_kept_months_typo_dates_and_empty_file(self):
        old = {"months": {"2026-12": 60, "2027-01": 100}, "kept": {}}
        self.assertEqual(fs.kept_months(old, {"2027-01": 30, "2062-01": 1}, "2027-02"), {"2026-12": 60})  # 2062 is a typo
        name = fs.DATASETS[fs.YTD]
        with tempfile.TemporaryDirectory() as tmp:
            raw = Path(tmp)
            fs.fetch(FakePortal({"2026-12": [[40.67686, -73.99604, "BIKE", "NYCTRR", "406B1", 60]]}, name, rows_updated=1), fs.YTD, raw=raw, today="2027-03")
            rec = fs.fetch(FakePortal({}, name, rows_updated=2), fs.YTD, raw=raw, today="2027-03")  # cleared, nothing new yet
            self.assertEqual((rec["months"], rec["kept"]), ({}, {"2026-12": 60}))
            self.assertTrue((raw / fs.YTD / "2026-12.csv").exists())
            with self.assertRaises(SystemExit):  # Historic is never empty
                fs.fetch(FakePortal({}, fs.DATASETS[fs.HIST]), fs.HIST, raw=raw)

    def test_a_typo_date_in_a_pull_saved_long_ago_is_left_out(self):
        """1.0's pulls kept a date like 2062. The layer must not reach there, or the night it goes counts as a loss."""
        row = [[40.67686, -73.99604, "BIKE", "NYCTRR", "406B1", 5]]
        with tempfile.TemporaryDirectory() as tmp:
            raw = Path(tmp) / "raw"
            write_raw(raw, bs.YTD, {"2026-08": row, "2026-09": row, "2062-01": row}, fs.DATASETS[fs.YTD])
            write_raw(raw, bs.HIST, {"2025-12": row, "2055-02": row}, fs.DATASETS[fs.HIST])
            meta = bs.build(duckdb.connect(), raw=raw, out=Path(tmp) / "out")
            self.assertEqual([m["month"] for m in meta["months"]], ["2025-12", "2026-08", "2026-09"])
            self.assertEqual((meta["last_month"], len(meta["not_published"])), ("2026-09", 7))

    def test_short_month_stops(self):
        months = {"2026-01": [[40.7, -73.9, "BIKE", "NYC", "406B1", 2]]}
        p = FakePortal(months, fs.DATASETS[fs.YTD])
        p.get_real = p.get
        p.get = lambda path, params=None: (b'[{"m": "2026-01-01T00:00:00", "n": "9"}]' if path.endswith(".json")
                                           else p.get_real(path, params))
        with tempfile.TemporaryDirectory() as tmp, self.assertRaises(SystemExit):
            fs.fetch(p, fs.YTD, raw=Path(tmp))

    def test_wrong_header_stops(self):
        with self.assertRaises(SystemExit):
            fs.page_sum(b'"latitude","reg_plate_num","n"\n"1","x","2"\n')

    def test_renamed_dataset_or_missing_column_stops(self):
        with tempfile.TemporaryDirectory() as tmp:
            with self.assertRaises(SystemExit):
                fs.fetch(FakePortal({}, "Something else"), fs.YTD, raw=Path(tmp))
        with self.assertRaises(SystemExit):
            fs.check_columns({"id": "x", "columns": [{"fieldName": "latitude"}]})


def write_raw(tmp: Path, ds: str, months: dict, name: str) -> None:
    (tmp / ds).mkdir(parents=True)
    for m, rows in months.items():
        (tmp / ds / f"{m}.csv").write_text(HEADER + "".join(",".join(f'"{x}"' for x in r) + "\n" for r in rows))
    (tmp / ds / "fetch.json").write_text(json.dumps({
        "dataset": ds, "name": name, "url": f"https://data.cityofnewyork.us/d/{ds}", "rowsUpdatedAt": 1793912990,
        "months": {m: sum(int(r[-1]) for r in rows) for m, rows in months.items()}, "no_date": 0}))


class BuildSummons(unittest.TestCase):
    def test_law_group(self):
        self.assertEqual(bs.law_group("NYC"), "NYC")
        self.assertEqual(bs.law_group("NYCTRR"), "NYC")
        self.assertEqual(bs.law_group("VTL"), "VTL")
        self.assertEqual(bs.law_group(None), "")

    def test_pick_months_ytd_wins(self):
        use, dropped = bs.pick_months(["2026-01", "2026-02"], ["2025-12", "2026-01"])
        self.assertEqual(use, {"2025-12": bs.HIST, "2026-01": bs.YTD, "2026-02": bs.YTD})
        self.assertEqual(dropped, ["2026-01"])

    def test_pick_months_stray_ytd_rows_never_replace_a_historic_month(self):
        # YTD carries 3 late rows dated 2025-12; the historic 2025-12 (50,000) stays.
        use, dropped = bs.pick_months({"2025-12": 3, "2026-01": 55000}, {"2025-12": 50000, "2025-11": 49000})
        self.assertEqual(use, {"2025-11": bs.HIST, "2025-12": bs.HIST, "2026-01": bs.YTD})
        self.assertEqual(dropped, [])
        # a typo date before the data starts is left out
        use, _ = bs.pick_months({"1926-01": 1, "2026-01": 5}, {})
        self.assertEqual(use, {"2026-01": bs.YTD})

    def test_merge_points_within_about_three_meters(self):
        moved = bs.merge_points([(4070000, -7400000, 5), (4070003, -7400004, 2), (4070010, -7400000, 1)])
        self.assertEqual(moved, {(4070003, -7400004): (4070000, -7400000)})
        # A chain joins at the busiest point.
        moved = bs.merge_points([(1, 1, 1), (4, 1, 1), (7, 1, 9)])
        self.assertEqual(set(moved.values()), {(7, 1)})
        # 3 lat5 units is 3.3 m and 4 lon5 units 3.4 m in NYC: never more than about 4.7 m apart.
        self.assertLess(((bs.MERGE_LAT5 * 1.11) ** 2 + (bs.MERGE_LON5 * 0.843) ** 2) ** 0.5, 7)

    def test_build_end_to_end(self):
        ytd = {"2026-01": [[40.67686, -73.99604, "BIKE", "NYCTRR", "406B1", 2],
                           [40.676865, -73.99604, "BIKE", "NYCTRR", "406B1", 1],  # 0.5 m away: joined
                           [0, 0, "CAR/SUV", "VTL", "1110A", 4]]}  # 0/0: not on the map
        hist = {"2025-12": [[40.76989, -73.9278, "CAR/SUV", "NYC", "4-07", 3]],
                "2026-01": [[40.76989, -73.9278, "CAR/SUV", "VTL", "1110A", 4]]}  # YTD has 2026-01 too, and more than half as many
        with tempfile.TemporaryDirectory() as tmp:
            raw, out = Path(tmp) / "raw", Path(tmp) / "out"
            write_raw(raw, bs.YTD, ytd, "Moving Violation B Summons (Year to Date)")
            write_raw(raw, bs.HIST, hist, "Moving Violation B Summons (Historic)")
            meta = bs.build(duckdb.connect(), raw=raw, out=out)
            self.assertEqual(meta["historic_months_dropped"], ["2026-01"])
            self.assertEqual(meta["summonses"], 10)  # YTD's 2026-01 (7) and the historic 2025-12 (3)
            self.assertEqual(meta["not_on_map"], 4)
            self.assertEqual(meta["on_map"], 6)
            self.assertEqual(meta["points_joined"], 1)
            self.assertEqual([m["month"] for m in meta["months"]], ["2025-12", "2026-01"])
            self.assertIn({"chg_law_cd": "NYCTRR", "group": "NYC", "summonses": 3}, meta["laws"])
            self.assertEqual(meta["point_note"], "NYPD's point for the block or corner, not the exact spot.")
            self.assertNotIn("midblock", json.dumps(meta).lower())
            con = duckdb.connect()
            rows = con.execute(f"SELECT lat5, lon5, n, community_board, borough FROM '{out}/2026-01.parquet'").fetchall()
            self.assertEqual(rows, [(4067686, -7399604, 3, 306.0, "Brooklyn")])
            cols = [r[0] for r in con.execute(f"DESCRIBE SELECT * FROM '{out}/2025-12.parquet'").fetchall()]
            self.assertFalse(set(cols) & set(bs.PLATES))
            self.assertEqual(con.execute(f"SELECT senate FROM '{out}/2025-12.parquet'").fetchone()[0], 59)

    def test_plate_column_refused(self):
        with tempfile.TemporaryDirectory() as tmp:
            raw = Path(tmp)
            write_raw(raw, bs.YTD, {"2026-01": [[40.7, -73.9, "BIKE", "NYC", "406B1", 1]]}, "x")
            f = raw / bs.YTD / "2026-01.csv"
            f.write_text(f.read_text().replace('"n"', '"reg_plate_num"', 1))
            with self.assertRaises(SystemExit):
                bs.build(duckdb.connect(), raw=raw, out=raw / "out")

    def test_counts_must_match_the_portal(self):
        with tempfile.TemporaryDirectory() as tmp:
            raw = Path(tmp)
            write_raw(raw, bs.YTD, {"2026-01": [[40.7, -73.9, "BIKE", "NYC", "406B1", 1]]}, "x")
            rec = json.loads((raw / bs.YTD / "fetch.json").read_text())
            rec["months"]["2026-01"] = 2
            (raw / bs.YTD / "fetch.json").write_text(json.dumps(rec))
            with self.assertRaises(SystemExit):
                bs.build(duckdb.connect(), raw=raw, out=raw / "out")


class FetchCrashes(unittest.TestCase):
    class P:
        def __init__(self, total, pages):
            self.total, self.pages, self.asked = total, pages, []

        def meta(self, ds):
            return {"name": "Motor Vehicle Collisions - Crashes"}

        def get(self, path, params=None):
            self.asked.append(params)
            if path.endswith(".json"):
                return json.dumps([{"n": str(self.total)}]).encode()
            n = self.pages.pop(0)
            return ("collision_id,crash_date\n" + "".join(f"{i},2026-01-01\n" for i in range(n))).encode()

    def test_pages_and_count(self):
        with tempfile.TemporaryDirectory() as tmp:
            fc.LIMIT, lim = 3, fc.LIMIT
            try:
                p = self.P(7, [3, 3, 1])
                got = fc.fetch(p, "2023-11-01", Path(tmp) / "crashes")
            finally:
                fc.LIMIT = lim
            self.assertEqual(got, {"rows": 7, "pages": 3, "count": 7})
            self.assertEqual(sorted(x.name for x in (Path(tmp) / "crashes").iterdir()), ["part-000.csv", "part-001.csv", "part-002.csv"])
            self.assertEqual([q.get("$offset") for q in p.asked[1:]], [0, 3, 6])
            self.assertTrue(all(q["$order"] == "collision_id" for q in p.asked[1:]))

    def test_a_date_that_has_not_come_yet_is_never_asked_for(self):
        """A wrong year, typed around New Year, would be the site's newest month."""
        with tempfile.TemporaryDirectory() as tmp:
            p = self.P(1, [1])
            fc.fetch(p, "2023-11-01", Path(tmp) / "crashes", today=dt.date(2027, 1, 2))
            self.assertEqual({q["$where"] for q in p.asked}, {"crash_date >= '2023-11-01' AND crash_date <= '2027-01-02'"})

    def test_short_pull_writes_nothing(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "crashes"
            out.mkdir()
            (out / "part-000.csv").write_text("old")
            with self.assertRaises(SystemExit):
                fc.fetch(self.P(10, [4]), "2023-11-01", out)
            self.assertEqual((out / "part-000.csv").read_text(), "old")  # the last good pull stays


class FetchPad(unittest.TestCase):
    def test_pad_url_follows_the_district_release(self):
        self.assertEqual(fp.pad_url("26D"),
                         "https://planninglabs.nyc3.digitaloceanspaces.com/geosearch-data/26d/labs-geosearch-pad-normalized.csv")
        self.assertEqual(fp.district_release(), "26d")

    def test_other_release_stops(self):
        fp.check_release("26d", "26d")
        with self.assertRaises(SystemExit):
            fp.check_release("26c", "26d")
        with self.assertRaises(SystemExit):
            fp.check_release(None, "26d")


class StationHouses(unittest.TestCase):
    def test_committed_list_is_26d_and_whole(self):
        ref = json.loads(st.REF.read_text())
        self.assertEqual(ref["pad_version"], "26d")
        self.assertEqual(len(ref["houses"]), 78)
        self.assertEqual(sorted(h["precinct"] for h in ref["houses"])[:3], [1, 5, 6])
        self.assertTrue(all(h["pad_check"]["bin_in_pad"] for h in ref["houses"]))

    def test_features_carry_no_numbers_about_the_house(self):
        fc = st.features({"houses": [{"precinct": 19, "name": "19th Precinct", "address": "153 East 67th Street",
                                      "borough": "Manhattan", "lon": -73.96, "lat": 40.77, "bin": "1", "bbl": "2",
                                      "page_url": "https://www.nyc.gov/x", "source_url": "https://www.nyc.gov/y",
                                      "checked": "2026-12-04", "summonses": 999}]})
        self.assertEqual(set(fc["features"][0]["properties"]), set(st.KEEP))

    def test_verify_stops_on_a_missing_building(self):
        ref = {"houses": [{"name": "x", "bin": "9999999", "lon": -73.9, "lat": 40.7}]}
        with tempfile.TemporaryDirectory() as tmp:
            pq = Path(tmp) / "pad.parquet"
            duckdb.sql(f"COPY (SELECT '1' AS bin, -73.9 AS lon, 40.7 AS lat, '26d' AS version) TO '{pq}'")
            with self.assertRaises(SystemExit):
                st.verify(ref, str(pq), "26d")
            ref["houses"][0]["bin"] = "1"
            self.assertEqual(st.verify(ref, str(pq), "26d")["houses"][0]["pad_check"]["distance_m"], 0.0)
            with self.assertRaises(SystemExit):
                st.verify(ref, str(pq), "26c")


class NoPlates(unittest.TestCase):
    def test_finds_a_plate_column_in_parquet_or_text(self):
        with tempfile.TemporaryDirectory() as tmp:
            d = Path(tmp)
            duckdb.sql(f"COPY (SELECT 1 AS n) TO '{d / 'ok.parquet'}'")
            self.assertEqual(cnp.plate_hits(d), [])
            duckdb.sql(f"COPY (SELECT 'X' AS reg_plate_num) TO '{d / 'bad.parquet'}'")
            (d / "meta.json").write_text('{"reg_state_cd": 1}')
            self.assertEqual(len(cnp.plate_hits(d)), 2)

    def test_finds_a_renamed_plate_column(self):
        with tempfile.TemporaryDirectory() as tmp:
            d = Path(tmp)
            duckdb.sql(f"COPY (SELECT 'X' AS Plate_ID, 'NY' AS reg_state) TO '{d / 'renamed.parquet'}'")
            self.assertEqual(len(cnp.plate_hits(d)), 2)



class CodesTest(unittest.TestCase):
    """build_codes.py (#122): words only on an exact, single match."""

    def test_join(self):
        nypd = [("VTL", "1151A"), ("VTL", "9G"), ("NYC", "50"), ("NYCTRR", "50"), ("VTL", "60"), ("NYC", "60"),
                ("VTL", "70"), ("TBT", "80"), ("TBTA", "80")]
        dmv = [("1151A", "NO YIELD"), ("1151-A", "NO YIELD ON SIDEWALK"), ("9", "NINE"), ("50", "STOP SIGN NYC"),
               ("60", "SIXTY"), ("70", "ONE"), ("70", "TWO"), ("80", "TOLL-TBTA")]
        laws, check = bc.join(nypd, dmv)
        self.assertEqual(laws, {"NYC": {"50": "Stop sign NYC", "60": None}, "TBT": {"80": "Toll-TBTA"},
                                "TBTA": {"80": "Toll-TBTA"}, "VTL": {"1151A": "No yield", "60": None, "70": None, "9G": None}})
        self.assertEqual([c.split(":")[0] for c in check], ["1151A", "60", "70"])

    def test_only_year_to_date_may_be_empty(self):
        class Empty:
            def get(self, path, params=None):
                return b"[]"
        self.assertEqual(bc.rows(Empty(), f"/resource/{fs.YTD}.json", "violation_code"), [])
        for path in (f"/resource/{fs.HIST}.json", bc.DMV):
            with self.assertRaises(SystemExit):
                bc.rows(Empty(), path, "violation_code")

    def test_merge_and_changes(self):
        """#136: words stay when DMV's four years no longer list a code; DMV's new words win."""
        old = {"NYC": {"50": "Stop sign", "51": "Gone from NYPD"}, "VTL": {"1": "One", "2": None, "3": "Three"}}
        new = {"NYC": {"50": None}, "VTL": {"1": "First", "2": "Two", "3": None, "4": None}}
        laws = bc.merge(old, new, {"1", "2", "3"})  # DMV lists 3 twice, so it has no words now; 50 not at all
        self.assertEqual(laws, {"NYC": {"50": "Stop sign", "51": "Gone from NYPD"},
                                "VTL": {"1": "First", "2": "Two", "3": None, "4": None}})
        self.assertEqual(bc.changes(old, laws), ["VTL 1: First (was: One)", "VTL 2: Two (was: no words)",
                                                 "VTL 3: no words (was: Three)", "VTL 4: no words (new code)"])
        self.assertEqual(bc.changes(laws, laws), [])
        self.assertEqual(old["VTL"]["1"], "One")  # the old list is not changed in place
        self.assertEqual(bc.merge({}, {"AC": {"9": "Nine"}, "VTL": {"1": None}}, {"9", "1"}),
                         {"AC": {"9": "Nine"}, "VTL": {"1": None}})  # a law, or a whole file, never seen before
        self.assertEqual(bc.join([("VTL", "9")], [("9", "  ")])[0], {"VTL": {"9": None}})  # blank is no words


class CheckMonths(unittest.TestCase):
    """check_summons.py (#136): which months the site is missing."""

    def test_problems(self):
        day = lambda y, m, d: dt.datetime(y, m, d, tzinfo=dt.UTC)  # noqa: E731
        counts = {fs.YTD: {"2027-01": 50000, "2027-02": 48000, "2062-01": 1}, fs.HIST: {"2026-12": 40000}}
        updated = {fs.YTD: day(2027, 4, 1), fs.HIST: day(2027, 4, 1)}
        full = {"2026-12": 39990, "2027-01": 49950, "2027-02": 47900}
        now = day(2027, 5, 3)
        self.assertEqual(cs.problems(counts, updated, full, now), [])
        self.assertEqual(cs.problems(counts, updated, {**full, "2062-01": 1}, now), [])  # a typo month on the site is no hole
        self.assertEqual(cs.problems(counts, updated, {"2026-12": 39990, "2027-01": 200}, now),
                         ["2027-01: NYPD has 50,000 summonses, the site has 200", "2027-02: NYPD has 48,000 summonses, the site has 0"])
        self.assertEqual(cs.problems(counts, updated, {"2026-12": 39990}, day(2027, 4, 3)), [])  # two days old: give it time
        # Last year lost from both of NYPD's files and from the site: the hole is still seen.
        self.assertEqual(cs.problems({**counts, fs.HIST: {}}, updated, {"2026-10": 9, "2027-01": 49950, "2027-02": 47900}, now),
                         ["2026-11: the site skips this month", "2026-12: the site skips this month"])


if __name__ == "__main__":
    unittest.main()
