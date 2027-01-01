# /// script
# requires-python = ">=3.11"
# dependencies = []
# ///
"""
Download NYC Motor Vehicle Collisions - Crashes (h9gi-nx95) from NYC Open Data, in pages, for
build.py. Replaces pipeline/fetch_soda.sh (#96) with the same query and the same files, through
soda.py's polite client: one request at a time, at least 2 s apart, an app token when
SOCRATA_APP_TOKEN is set, Retry-After honored on 429 and 503 (Data SOP rule 10).

The query is fetch_soda.sh's (https://dev.socrata.com/docs/queries, /docs/paging):
  /resource/h9gi-nx95.csv  $where=crash_date from 'SINCE' to today  $order=collision_id
                           $limit=50000  $offset=0, 50000, ...
with every column, as before (build.py reads the columns it needs by name).

Two checks fetch_soda.sh did not make (Data SOP rule 12): one $select=count(*) with the same
$where first, and the pages must add up to it, or nothing is written. The pages go to a temp
folder and are swapped in whole, so a failed run never leaves half a pull.

Writes OUT_DIR/part-NNN.csv, as fetch_soda.sh did.

Usage: uv run pipeline/fetch_crashes.py SINCE_DATE OUT_DIR [--through DATE]    (e.g. 2023-11-01 data/raw/crashes)
  --through: the last crash date to ask for, for the older crashes reread once a month (pack_history.py).
  Asked a year at a time: past $offset=1000000 the City's server answers HTTP 500 (2027-01-01).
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

DATASET = "h9gi-nx95"
NAME = "Motor Vehicle Collisions - Crashes"
LIMIT = 50000


def log(event: str, **kw) -> None:
    soda.log("fetch_crashes", event, **kw)


def rows_in(body: bytes) -> int:
    """Data rows in one CSV page (quoted newlines counted right)."""
    reader = csv.reader(io.StringIO(body.decode("utf-8")))
    if next(reader, None) is None:
        return 0
    return sum(1 for _ in reader)


def fetch(portal: soda.Portal, since: str, out: pathlib.Path, today: dt.date | None = None, through: dt.date | None = None) -> dict:
    meta = portal.meta(DATASET)
    if NAME.lower() not in (meta.get("name") or "").lower():
        raise SystemExit(f"{DATASET} is now named {meta.get('name')!r}, expected {NAME!r}; check the portal")
    # never a date that has not come yet (a wrong year, typed around New Year): one would make it the newest month
    where = f"crash_date >= '{since}' AND crash_date <= '{through or today or dt.date.today()}'"
    total = int(json.loads(portal.get(f"/resource/{DATASET}.json", {"$select": "count(*) AS n", "$where": where}))[0]["n"])
    log("count", since=since, rows=total)
    tmp = out.parent / f".{out.name}.tmp"
    shutil.rmtree(tmp, ignore_errors=True)
    tmp.mkdir(parents=True)
    got, i = 0, 0
    years = range(int(since[:4]), through.year + 1) if through else []
    for part in [f"{where} AND crash_date >= '{y}-01-01' AND crash_date <= '{y}-12-31'" for y in years] or [where]:
        offset = 0
        while True:
            body = portal.get(f"/resource/{DATASET}.csv", {"$where": part, "$order": "collision_id",
                                                            "$limit": LIMIT, "$offset": offset})
            n = rows_in(body)
            (tmp / f"part-{i:03d}.csv").write_bytes(body)
            log("page", page=i, offset=offset, rows=n)
            got += n
            offset += n
            i += 1
            if n < LIMIT:
                break
    if got < total:
        # Rows added while paging can make got > total; fewer means a page came back short.
        shutil.rmtree(tmp, ignore_errors=True)
        raise SystemExit(f"{DATASET}: pages added up to {got} rows, count(*) said {total}; not writing")
    if out.exists():
        shutil.rmtree(out)
    tmp.rename(out)
    log("wrote", out=str(out), rows=got, pages=i, count=total)
    return {"rows": got, "pages": i, "count": total}


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("since", help="first crash date, YYYY-MM-DD")
    ap.add_argument("out", type=pathlib.Path, help="folder for part-NNN.csv")
    ap.add_argument("--through", type=dt.date.fromisoformat, help="last crash date, YYYY-MM-DD (default: today)")
    args = ap.parse_args()
    dt.date.fromisoformat(args.since)  # stops on a malformed date before asking the portal
    token = soda.token_from_env()
    log("start", app_token="set" if token else "unset")
    portal = soda.Portal(token, "fetch_crashes")
    fetch(portal, args.since, args.out, through=args.through)
    log("done", requests=portal.requests)


if __name__ == "__main__":
    main()
