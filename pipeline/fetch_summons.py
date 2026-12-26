# /// script
# requires-python = ">=3.11"
# dependencies = []
# ///
"""
NYPD moving-violation (B) summonses, every vehicle category, counted on NYC Open Data, for the
map's "Traffic summonses (NYPD)" layer (#84).

  57p3-pdcj  Moving Violation B Summons (Year to Date)   NYPD, quarterly
  bme5-7ty4  Moving Violation B Summons (Historic)       NYPD, 2018 to the end of last year

Ported from BetaNYC/bikestat pipeline/fetch_summons.py (main, 5736c87), with two changes:

1. Every vehicle category, not bike-type only (Noel, 2026-12-06). That is about 650,000
   summonses a year, so the rows are not downloaded one by one. The portal counts them:
   one SoQL query per month (https://dev.socrata.com/docs/queries/group,
   https://dev.socrata.com/docs/functions/date_trunc_ym),

     $select = latitude, longitude, veh_category, chg_law_cd, violation_code, count(*) AS n
     $where  = violation_date in that month
     $group  = the five columns          $order = the five columns (stable paging)

   which gives about 21,000 rows a month instead of about 50,000 (measured on 2026-09: 21,034
   rows, 1.2 MB, adding up to the month's 49,477 summonses).
2. The group columns are checked against each dataset's metadata (/api/views/<id>.json), never
   typed in unchecked.

License plates are never downloaded: `reg_plate_num` and `reg_state_cd` are in NEVER and can
never be selected or grouped on (Noel, 2026-12-04, the Data SOP rule 7). Socrata's own point
columns and :@computed_region_* columns are never used (rule 3).

Checks (Data SOP rule 12): one count query per dataset gives each month's summonses
(date_trunc_ym, count(*)); a month's pages must add up to it or the run stops. Summonses with
no violation_date are counted (`no_date`) and not fetched. A month that has not come yet is a typo date
(more likely around New Year): it is logged and left out.

Polite (rule 10, #96): soda.py, one request at a time, 2 s apart, Retry-After honored.

Writes data/raw/summons/<id>/<YYYY-MM>.csv and data/raw/summons/<id>/fetch.json
(rowsUpdatedAt, the query, the months and their counts). A dataset whose rowsUpdatedAt, columns
and query match fetch.json is not asked again (--force refetches). A pull is written to a temp
folder and swapped in whole; an interrupted pull keeps the months it finished, and a rerun with
the same rowsUpdatedAt asks only for the rest.

New year (#136): Year to Date starts over each year, and Historic gets the finished year later. A
month of an earlier year that Year to Date no longer has, or has only a few late rows of, is kept
from the last pull and listed in fetch.json as `kept`. build_summons.py uses it until Historic has it.

Usage: uv run pipeline/fetch_summons.py [--dataset 57p3-pdcj] [--force]
"""
import argparse
import csv
import datetime as dt
import io
import json
import pathlib
import shutil
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import soda  # noqa: E402

ROOT = pathlib.Path(__file__).resolve().parent.parent
RAW = ROOT / "data/raw/summons"
YTD, HIST = "57p3-pdcj", "bme5-7ty4"
DATASETS = {YTD: "Moving Violation B Summons (Year to Date)", HIST: "Moving Violation B Summons (Historic)"}
NEVER = frozenset({"reg_plate_num", "reg_state_cd", "location_point", "location"})
GROUP = ("latitude", "longitude", "veh_category", "chg_law_cd", "violation_code")
REQUIRED = ("violation_date", *GROUP)
PAGE = 50000


def log(event: str, **kw) -> None:
    soda.log("fetch_summons", event, **kw)


def check_columns(meta: dict) -> None:
    cols = soda.columns(meta)
    missing = [c for c in REQUIRED if c not in cols]
    if missing:
        raise SystemExit(f"{meta.get('id')}: no column(s) {missing}; read the dataset's data dictionary before trusting it")
    if NEVER & set(GROUP):
        raise SystemExit(f"a plate or point column is in GROUP {sorted(NEVER & set(GROUP))}; never")


def month_where(month: str) -> str:
    """violation_date within one month (YYYY-MM). violation_date is a floating timestamp."""
    y, m = int(month[:4]), int(month[5:7])
    ny, nm = (y + 1, 1) if m == 12 else (y, m + 1)
    return f"violation_date >= '{y:04d}-{m:02d}-01T00:00:00' AND violation_date < '{ny:04d}-{nm:02d}-01T00:00:00'"


def month_query(month: str, offset: int) -> dict:
    cols = ", ".join(GROUP)
    return {"$select": f"{cols}, count(*) AS n", "$where": month_where(month), "$group": cols,
            "$order": cols, "$limit": PAGE, "$offset": offset}


def month_counts(portal: soda.Portal, ds: str) -> tuple[dict[str, int], int]:
    """Summonses per month (YYYY-MM) as the portal counts them, and how many have no date."""
    rows = json.loads(portal.get(f"/resource/{ds}.json", {
        "$select": "date_trunc_ym(violation_date) AS m, count(*) AS n", "$group": "m", "$order": "m", "$limit": 1000}))
    out, no_date = {}, 0
    for r in rows:
        if r.get("m"):
            out[r["m"][:7]] = int(r["n"])
        else:
            no_date += int(r["n"])
    return out, no_date


def page_sum(body: bytes) -> tuple[int, int]:
    """(rows, summonses) in one CSV page; stops if the header is not the columns asked for."""
    reader = csv.reader(io.StringIO(body.decode("utf-8")))
    header = next(reader, None)
    if header is None:
        return 0, 0
    if header != [*GROUP, "n"]:
        raise SystemExit(f"CSV header {header} is not the columns asked for {[*GROUP, 'n']}")
    rows = total = 0
    for r in reader:
        rows += 1
        total += int(r[-1])
    return rows, total


def fetch_month(portal: soda.Portal, ds: str, month: str, want: int) -> bytes:
    pages, got, offset = [], 0, 0
    while True:
        body = portal.get(f"/resource/{ds}.csv", month_query(month, offset))
        rows, n = page_sum(body)
        if rows == 0:
            break
        pages.append(body if not pages else body.split(b"\n", 1)[1])  # one header per month
        got += n
        offset += rows
        if rows < PAGE:
            break
    if got != want:
        raise SystemExit(f"{ds} {month}: pages add up to {got} summonses, count(*) said {want}; not writing")
    return b"".join(p if p.endswith(b"\n") else p + b"\n" for p in pages)


def kept_months(old: dict, counts: dict[str, int], today: str) -> dict[str, int]:
    """The months of earlier years to keep from the last pull: {month: summonses}. A month of the
    newest year is never kept: there NYPD's own file is right. `today` is YYYY-MM; a later month is a
    typo date. With no months at all (cleared for the new year), everything is kept."""
    year = max((m for m in counts if m <= today), default="9999")[:4]
    return {m: n for m, n in sorted({**old.get("kept", {}), **old.get("months", {})}.items())
            if m[:4] < year and counts.get(m, 0) * 2 < n}


def fetch(portal: soda.Portal, ds: str, force: bool = False, raw: pathlib.Path = RAW,
          today: str | None = None) -> dict:
    meta = portal.meta(ds)
    if DATASETS[ds].lower() not in (meta.get("name") or "").lower():
        raise SystemExit(f"{ds} is now named {meta.get('name')!r}, expected {DATASETS[ds]!r}; check the portal")
    check_columns(meta)
    folder, tmp = raw / ds, raw / f".{ds}.tmp"
    query = {"select": f"{', '.join(GROUP)}, count(*) AS n", "group": list(GROUP), "per": "month"}
    rec_p = folder / "fetch.json"
    old = json.loads(rec_p.read_text()) if rec_p.exists() else {}
    if not force and old:
        if old.get("rowsUpdatedAt") == meta.get("rowsUpdatedAt") and old.get("query") == query:
            log("skip", dataset=ds, reason="rowsUpdatedAt unchanged", summonses=old["summonses"])
            return old
    counts, no_date = month_counts(portal, ds)
    today = today or dt.date.today().strftime("%Y-%m")
    if later := {m: counts.pop(m) for m in sorted(counts) if m > today}:  # typo dates, as the ones before 2018
        log("later", dataset=ds, months=later, reason="a date that has not come yet; left out")
    log("counts", dataset=ds, months=len(counts), summonses=sum(counts.values()), no_date=no_date)
    if not counts and ds != YTD:  # only Year to Date can be empty, at the new year
        raise SystemExit(f"{ds}: the portal counts no summonses; keeping the last pull")
    # Resume: months finished by an interrupted pull of the same rowsUpdatedAt are kept.
    prog_p = tmp / "progress.json"
    prog = json.loads(prog_p.read_text()) if prog_p.exists() else {}
    if prog.get("rowsUpdatedAt") != meta.get("rowsUpdatedAt") or prog.get("query") != query:
        shutil.rmtree(tmp, ignore_errors=True)
        prog = {"rowsUpdatedAt": meta.get("rowsUpdatedAt"), "query": query, "done": {}}
    tmp.mkdir(parents=True, exist_ok=True)
    for month, want in sorted(counts.items()):
        if prog["done"].get(month) == want and (tmp / f"{month}.csv").exists():
            continue
        (tmp / f"{month}.csv").write_bytes(fetch_month(portal, ds, month, want))
        prog["done"][month] = want
        prog_p.write_text(json.dumps(prog))
        log("month", dataset=ds, month=month, summonses=want)
    prog_p.unlink(missing_ok=True)  # never written when there are no months
    # ponytail: kept months stay in the saved pull for good (about 10 MB a year), used or not.
    kept = kept_months(old, counts, today) if ds == YTD else {}
    for month in kept:
        shutil.copyfile(folder / f"{month}.csv", tmp / f"{month}.csv")
        counts.pop(month, None)
    if kept:
        log("kept", dataset=ds, months=list(kept), reason="Year to Date no longer has them")
    rec = {"dataset": ds, "name": meta["name"], "url": f"{soda.PORTAL}/d/{ds}",
           "rowsUpdatedAt": meta.get("rowsUpdatedAt"), "query": query, "months": counts,
           "kept": kept, "summonses": sum(counts.values()), "no_date": no_date}
    (tmp / "fetch.json").write_text(json.dumps(rec, indent=1) + "\n")
    shutil.rmtree(folder, ignore_errors=True)
    tmp.rename(folder)
    log("wrote", dataset=ds, months=len(counts), summonses=rec["summonses"])
    return rec


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--dataset", action="append", choices=sorted(DATASETS), help="one dataset (default: both)")
    ap.add_argument("--force", action="store_true", help="fetch even if rowsUpdatedAt is unchanged")
    args = ap.parse_args()
    token = soda.token_from_env()
    log("start", app_token="set" if token else "unset")
    portal = soda.Portal(token, "fetch_summons")
    for ds in args.dataset or [YTD, HIST]:
        fetch(portal, ds, args.force)
    log("done", requests=portal.requests)


if __name__ == "__main__":
    main()
