"""
Which months of illegal parking complaints a nightly build must read again from BoardStat (#36).

Pure functions, no DuckDB and no network, so tests can run them (pipeline/test_parking_months.py,
run by site/tests/pipeline.test.mjs).

What BoardStat rewrites each night (read from its code and logs, 2026-11-20):
- BoardStat's build (boardstat_build.py fetch_month) downloads again, whole, every month that
  ended 60 days ago or less: on 2026-11-20 that was 2026-09, 2026-10 and 2026-11, every night
  ("month_fetched" in ~/Library/Logs/boardstat-nightly on office-mac). Anything in those months
  can change: new rows, edits, deletions. RECENT_DAYS below is the same 60.
- Older months are only patched with the rows the City re-stamped (boardstat_nightly.py
  patch_cache): about 81 month files are patched each night, but for Illegal Parking every
  change in 18 nights of BoardStat's own diffs (2026-11-05 to 11-20, 177,219 rows) was in the
  current month or the one before: new rows, and updates that all changed the status (the
  diffs keep only the status; status is not in our files). On Sundays BoardStat also compares each month's row count with the City's and
  downloads a mismatched month again, which could change any month.
So a nightly reads again:
1. the months BoardStat downloads whole (ended RECENT_DAYS or less before BoardStat's build);
2. any older month whose Illegal Parking counts per community district changed in BoardStat's
   own agg/month_type.parquet (catches the Sunday re-downloads and late rows; ~0.6 MB to read);
3. the month of the previous `through` date and every month after it (the last month is cut at
   the newest crash, which moves), and any month missing from what was saved.
And it reads everything (a full read) when nothing was saved, when the saved months were built
by different code or boundaries (FINGERPRINT, same idea as the deploy's data key, #75), when the
newest crash date went backwards, or when the last full read is FULL_EVERY_DAYS old or more
(a weekly check for edits the counts cannot show, such as a moved point or changed type).
"""
import datetime as dt

FIRST_MONTH = "2020-01"  # BoardStat holds 311 from 2020-01-01 on
RECENT_DAYS = 60  # boardstat_build.fetch_month: months that ended more than 60 days ago are reused
FULL_EVERY_DAYS = 7


def month_of(day: str) -> str:
    """'2026-11-15' -> '2026-11'."""
    return day[:7]


def months_between(first: str, last: str) -> list[str]:
    """Every 'YYYY-MM' from first to last, inclusive."""
    y, m = map(int, first.split("-"))
    out = []
    while f"{y}-{m:02d}" <= last:
        out.append(f"{y}-{m:02d}")
        y, m = (y + 1, 1) if m == 12 else (y, m + 1)
    return out


def month_end(month: str) -> dt.date:
    """First day of the next month (BoardStat's window end, exclusive)."""
    y, m = map(int, month.split("-"))
    return dt.date(y + 1, 1, 1) if m == 12 else dt.date(y, m + 1, 1)


def boardstat_recent(month: str, boardstat_day: dt.date) -> bool:
    """Does BoardStat download this month whole each night? Its rule: the month ended
    RECENT_DAYS or fewer days before the build (boardstat_build.fetch_month)."""
    return (boardstat_day - month_end(month)).days <= RECENT_DAYS


def plan(saved: dict | None, *, fingerprint: str, through: str, boardstat_day: dt.date,
         sigs: dict[str, str] | None, on_disk: set[str], today: dt.date) -> dict:
    """What to read tonight.

    saved:      the last build's meta.json (None if there is none)
    through:    newest crash date tonight, 'YYYY-MM-DD'
    sigs:       tonight's per-month signature of BoardStat's Illegal Parking counts, or None if
                they could not be read
    on_disk:    months whose saved file exists
    Returns {"full": bool, "months": [...], "why": str}; months is every month to read.
    """
    every = months_between(FIRST_MONTH, month_of(through))
    build = (saved or {}).get("build") or {}

    def full(why: str) -> dict:
        return {"full": True, "months": every, "why": why}

    if not saved or not on_disk:
        return full("no saved months")
    if build.get("fingerprint") != fingerprint:
        return full("saved months were built by different code or boundaries")
    if through < saved.get("through", ""):
        return full(f"newest crash date went back ({saved.get('through')} -> {through})")
    if sigs is None:
        return full("could not read BoardStat's monthly counts")
    last_full = build.get("full_read_at")
    if not last_full or (today - dt.date.fromisoformat(last_full[:10])).days >= FULL_EVERY_DAYS:
        return full(f"weekly full read (last one {last_full or 'unknown'})")

    old_sigs = {m["month"]: m.get("boardstat_sig") for m in saved.get("months", [])}
    since = month_of(saved["through"])
    pick, why = [], {}
    for m in every:
        if m not in on_disk or m not in old_sigs:
            why[m] = "not saved"
        elif m >= since:
            why[m] = "newest month"
        elif boardstat_recent(m, boardstat_day):
            why[m] = "BoardStat downloads it whole each night"
        elif sigs.get(m) != old_sigs[m]:
            why[m] = "BoardStat's counts changed"
        else:
            continue
        pick.append(m)
    text = "; ".join(f"{m} ({w})" for m, w in why.items())
    return {"full": False, "months": pick, "why": text or "nothing changed"}
