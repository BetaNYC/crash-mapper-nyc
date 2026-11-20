"""Tests for pipeline/parking_months.py: which months a nightly reads again (#36).
Standard library only. Run: python3 -m unittest pipeline/test_parking_months.py
(site/tests/pipeline.test.mjs runs it as part of `npm test`)."""
import datetime as dt
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from parking_months import FULL_EVERY_DAYS, boardstat_recent, month_end, months_between, plan  # noqa: E402

FP = "abc"
TODAY = dt.date(2026, 11, 21)
EVERY = months_between("2020-01", "2026-11")


def saved(through="2026-11-15", fp=FP, full_at="2026-11-18T12:00:00+00:00", sigs=None):
    return {"through": through, "build": {"fingerprint": fp, "full_read_at": full_at},
            "months": [{"month": m, "boardstat_sig": (sigs or {}).get(m, "s-" + m)} for m in EVERY]}


SIGS = {m: "s-" + m for m in EVERY}


def run(s, **kw):
    args = dict(fingerprint=FP, through="2026-11-16", boardstat_day=dt.date(2026, 11, 21),
                sigs=SIGS, on_disk=set(EVERY), today=TODAY)
    args.update(kw)
    return plan(s, **args)


class Months(unittest.TestCase):
    def test_months_between(self):
        self.assertEqual(months_between("2025-11", "2026-02"), ["2025-11", "2025-12", "2026-01", "2026-02"])
        self.assertEqual(len(EVERY), 83)

    def test_boardstat_60_day_rule(self):
        # boardstat_build.fetch_month: a month is downloaded again while it ended <= 60 days ago
        self.assertEqual(month_end("2026-09"), dt.date(2026, 10, 1))
        self.assertEqual(month_end("2026-12"), dt.date(2027, 1, 1))
        day = dt.date(2026, 11, 20)
        self.assertTrue(boardstat_recent("2026-09", day))  # ended 50 days before
        self.assertFalse(boardstat_recent("2026-08", day))  # ended 81 days before
        self.assertTrue(boardstat_recent("2026-08", dt.date(2026, 10, 31)))  # exactly 60
        self.assertFalse(boardstat_recent("2026-08", dt.date(2026, 11, 1)))  # 61


class Plan(unittest.TestCase):
    def test_typical_night_reads_three_months(self):
        p = run(saved())
        self.assertFalse(p["full"])
        self.assertEqual(p["months"], ["2026-09", "2026-10", "2026-11"])

    def test_full_read_when_nothing_saved(self):
        self.assertTrue(run(None)["full"])
        self.assertTrue(run(saved(), on_disk=set())["full"])
        self.assertEqual(run(None)["months"], EVERY)

    def test_full_read_when_code_or_boundaries_changed(self):
        p = run(saved(fp="old"))
        self.assertTrue(p["full"])
        self.assertIn("different code", p["why"])

    def test_full_read_weekly(self):
        week_ago = (TODAY - dt.timedelta(days=FULL_EVERY_DAYS)).isoformat()
        self.assertTrue(run(saved(full_at=week_ago))["full"])
        self.assertFalse(run(saved(full_at=(TODAY - dt.timedelta(days=FULL_EVERY_DAYS - 1)).isoformat()))["full"])
        self.assertTrue(run(saved(full_at=None))["full"])

    def test_full_read_when_counts_unreadable_or_dates_go_back(self):
        self.assertTrue(run(saved(), sigs=None)["full"])
        self.assertTrue(run(saved(through="2026-11-17"))["full"])

    def test_old_month_with_changed_counts_is_read(self):
        sigs = dict(SIGS, **{"2023-04": "changed"})
        p = run(saved(), sigs=sigs)
        self.assertEqual(p["months"], ["2023-04", "2026-09", "2026-10", "2026-11"])
        self.assertIn("2023-04 (BoardStat's counts changed)", p["why"])

    def test_missing_saved_month_is_read(self):
        p = run(saved(), on_disk=set(EVERY) - {"2021-02"})
        self.assertEqual(p["months"], ["2021-02", "2026-09", "2026-10", "2026-11"])

    def test_new_month_and_the_cut_month(self):
        # crashes were through Oct 28; tonight through Nov 3: October (cut at the 28th) and November
        s = saved(through="2026-10-28")
        s["months"] = [m for m in s["months"] if m["month"] <= "2026-10"]
        p = run(s, through="2026-11-03", boardstat_day=dt.date(2026, 11, 5),
                on_disk=set(EVERY) - {"2026-11"})
        self.assertEqual(p["months"], ["2026-09", "2026-10", "2026-11"])
        self.assertIn("2026-11 (not saved)", p["why"])

    def test_boardstat_window_moves_on_the_first(self):
        # On Dec 1, Sept ended 61 days ago: BoardStat stops downloading it whole that night.
        s = saved(through="2026-11-28")
        p = run(s, through="2026-11-29", boardstat_day=dt.date(2026, 11, 30), today=dt.date(2026, 11, 22))
        self.assertEqual(p["months"], ["2026-09", "2026-10", "2026-11"])
        p = run(s, through="2026-11-29", boardstat_day=dt.date(2026, 12, 1), today=dt.date(2026, 11, 22))
        self.assertEqual(p["months"], ["2026-10", "2026-11"])


if __name__ == "__main__":
    unittest.main()
