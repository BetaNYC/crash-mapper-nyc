# /// script
# requires-python = ">=3.11"
# dependencies = ["duckdb>=1.1"]
# ///
"""
Does the site show every month of summonses NYPD has published (#136)? Compares NYC Open Data's
count per month with the site's own data/summons/meta.json. Changes nothing. Four small requests to
NYC Open Data through soda.py (the metadata and one count query per dataset; never a plate).

It reports a month when
- NYPD has it and the site has less than SHORT of it (the site leaves off the few with no usable
  point, 0.1% on 2026-12-23), and NYPD's file is more than GRACE_DAYS old: the nightly job may
  need a few nights for a big update;
- the site skips it: a hole between its first and last month.

Prints Markdown, or nothing when all is well. .github/workflows/check-summons.yml puts it in an issue.
Usage: uv run pipeline/check_summons.py site-meta.json
"""
import datetime as dt
import json
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import soda  # noqa: E402
from build_summons import pick_months  # noqa: E402
from fetch_summons import DATASETS, HIST, YTD, month_counts  # noqa: E402

SHORT = 0.9
GRACE_DAYS = 7


def problems(counts: dict[str, dict[str, int]], updated: dict[str, dt.datetime], site: dict[str, int],
             now: dt.datetime) -> list[str]:
    """One line per month the site should have and does not. `counts` and `updated` are per dataset."""
    out, today = [], now.strftime("%Y-%m")  # a later month is a typo date
    for m, ds in pick_months(counts[YTD], counts[HIST])[0].items():
        n, k = counts[ds][m], site.get(m, 0)
        if m <= today and k < n * SHORT and now - updated[ds] > dt.timedelta(days=GRACE_DAYS):
            out.append(f"{m}: NYPD has {n:,} summonses, the site has {k:,}")
    real = [x for x in site if x <= today]
    y, m = map(int, min(real, default=today).split("-"))
    said = {line[:7] for line in out}
    while (month := f"{y}-{m:02d}") < max(real, default=today):
        if month not in site and month not in said:
            out.append(f"{month}: the site skips this month")
        y, m = (y + 1, 1) if m == 12 else (y, m + 1)
    return sorted(out)


def main() -> None:
    site = {x["month"]: x["summonses"] for x in json.loads(pathlib.Path(sys.argv[1]).read_text())["months"]}
    portal = soda.Portal(soda.token_from_env(), "check_summons")
    counts = {ds: month_counts(portal, ds)[0] for ds in DATASETS}
    updated = {ds: dt.datetime.fromtimestamp(portal.meta(ds)["rowsUpdatedAt"], dt.UTC) for ds in DATASETS}
    soda.log("check_summons", "compared", nypd_newest=max(counts[YTD], default=None), site_newest=max(site, default=None),
             updated={ds: t.date().isoformat() for ds, t in updated.items()})
    found = problems(counts, updated, site, dt.datetime.now(dt.UTC))
    if found:
        print("The map's traffic summonses are missing months:", "", *(f"- {x}" for x in found), "",
              "Look at the newest **Build and deploy** run (Actions): the steps *Download traffic summons counts* and "
              "*Build traffic summons data* can fail without stopping the site. Running it again by hand resumes the download.", sep="\n")


if __name__ == "__main__":
    main()
