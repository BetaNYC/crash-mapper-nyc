# /// script
# requires-python = ">=3.11"
# dependencies = ["duckdb>=1.1"]
# ///
"""
Words for the violation codes on the map's traffic summonses (#122). NYPD publishes the codes
with no descriptions; NYS DMV publishes both, so BetaNYC joins the two:

  57p3-pdcj, bme5-7ty4  NYPD summonses (year to date, historic): every law and code in use
  q4hy-kbtf             NYS DMV, Traffic Tickets Issued: Four Year Window (data.ny.gov):
                        violation_charged_code, violation_description

Rules (never guess):
- a code gets words only when DMV has exactly that code, character for character. The dash
  matters: 1151A is section 1151(a), 1151-A is section 1151-a, another rule. NYPD writes no dash;
- DMV gives no law, so a code NYPD uses under two laws gets no words (none on 2026-12-23). TBT
  and TBTA count as one: DMV's words for the codes under both end in "TBTA";
- a code DMV gives two descriptions gets no words;
- a code with no match is kept with null, and the site shows the code alone.
Every code left out by the second or third rule, and every pair that differs only by a dash, is
printed for a person to check. DMV's words are not rewritten, only taken out of capitals.

.github/workflows/check-summons.yml runs this once a month (#136) and opens a pull request when the
words change: a person checks them, so this is not in the nightly job. A new code shows alone until
then. Nothing is written when the words are the same. A code or its words already in the file stay
when NYPD or DMV stops listing them: DMV's list covers four years, the map more.

Output  site/src/lib/violation-codes.json
Usage   uv run pipeline/build_codes.py
"""
import collections
import datetime as dt
import json
import pathlib
import re
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import soda  # noqa: E402
from build_summons import law_group  # noqa: E402
from fetch_summons import DATASETS, YTD  # noqa: E402

OUT = pathlib.Path(__file__).resolve().parent.parent / "site/src/lib/violation-codes.json"
DMV = "https://data.ny.gov/resource/q4hy-kbtf.json"
LIMIT = 50000
# Kept in capitals: names, and short forms DMV does not spell out.
CAPS = set("NYC NYS TBTA DMV CMV CDL ATV FDR DR HOV MPH MGW DJ TV U DL MCY MTC ESK LU CL6".split())


def plain(words: str) -> str:
    """'NYC REDLIGHT' -> 'NYC redlight': capitals only at the start and in CAPS."""
    s = re.sub(r"[A-Z0-9]+", lambda m: m[0] if m[0] in CAPS else m[0].lower(), " ".join(words.split()))
    return s[:1].upper() + s[1:]


def join(nypd: list[tuple[str, str]], dmv: list[tuple[str, str]]) -> tuple[dict, list[str]]:
    """{law: {code: words or None}} for every (law, code) NYPD uses, and what a person should check."""
    words, laws, bare = collections.defaultdict(set), collections.defaultdict(set), collections.defaultdict(set)
    for code, w in dmv:
        if code and (w or "").strip():
            words[code].add(w)
            bare[re.sub(r"\W", "", code)].add(code)
    for law, code in nypd:
        laws[code].add(law_group(law))
    one = {"TBT": "TBTA"}
    mixed = {c for c, ls in laws.items() if len({one.get(x, x) for x in ls}) > 1}
    out, check = collections.defaultdict(dict), []
    for code in sorted(c for c in laws if c):
        found = words.get(code, set())
        if found and code in mixed:
            check.append(f"{code}: used under {sorted(laws[code])}, DMV gives no law; no words")
        if len(found) > 1:
            check.append(f"{code}: DMV has {sorted(found)}; no words")
        for other in sorted(bare[re.sub(r"\W", "", code)] - {code}):
            check.append(f"{code}: {sorted(found) or 'no words'}, but DMV also has {other}: {sorted(words[other])}")
        ok = len(found) == 1 and code not in mixed
        for law in laws[code]:
            out[law][code] = plain(next(iter(found))) if ok else None
    return {law: out[law] for law in sorted(out)}, check


def merge(old: dict, new: dict, dmv_codes: set[str]) -> dict:
    """`new` over `old`. An old code stays, and keeps its words while DMV does not list it."""
    out = {law: dict(codes) for law, codes in old.items()}
    for law, codes in new.items():
        mine = out.setdefault(law, {})
        for code, words in codes.items():
            if words or code in dmv_codes or code not in mine:
                mine[code] = words
    return {law: dict(sorted(out[law].items())) for law in sorted(out)}


def changes(old: dict, new: dict) -> list[str]:
    """One line per code that is new or whose words changed."""
    return [f"{law} {code}: {words or 'no words'}" + (f" (was: {old[law][code] or 'no words'})" if code in old.get(law, {}) else " (new code)")
            for law, codes in new.items() for code, words in codes.items() if old.get(law, {}).get(code, "") != words]


def rows(portal: soda.Portal, path: str, cols: str) -> list[dict]:
    got = json.loads(portal.get(path, {"$select": f"{cols}, count(*) AS n", "$group": cols, "$order": cols, "$limit": LIMIT}))
    empty_ok = YTD in path  # Year to Date can be empty at the new year (#136)
    if (not got and not empty_ok) or len(got) >= LIMIT:
        raise SystemExit(f"{path}: {len(got)} rows; expected some, and fewer than {LIMIT}")
    return got


def main() -> None:
    portal = soda.Portal(soda.token_from_env(), "build_codes")
    nypd = [r for ds in DATASETS for r in rows(portal, f"/resource/{ds}.json", "chg_law_cd, violation_code")]
    dmv = rows(portal, DMV, "violation_charged_code, violation_description")
    laws, check = join([(r.get("chg_law_cd", ""), r.get("violation_code", "")) for r in nypd],
                       [(r.get("violation_charged_code", ""), r.get("violation_description", "")) for r in dmv])
    old = json.loads(OUT.read_text())["laws"] if OUT.exists() else {}
    laws = merge(old, laws, {r.get("violation_charged_code") for r in dmv if (r.get("violation_description") or "").strip()})
    changed = changes(old, laws)
    if changed:
        OUT.write_text(json.dumps({"built": dt.date.today().isoformat(), "laws": laws}, indent=1) + "\n")
    print("changed:", *(changed or ["nothing; file not written"]), sep="\n  ")
    hit = sum(int(r["n"]) for r in nypd if laws.get(law_group(r.get("chg_law_cd")), {}).get(r.get("violation_code")))
    total = sum(int(r["n"]) for r in nypd)
    print(f"{sum(map(len, laws.values()))} codes, {sum(1 for c in laws.values() for w in c.values() if w)} with words; "
          f"{hit:,} of {total:,} summonses ({hit / total:.1%})")
    print("no words:", ", ".join(f"{law}|{c}" for law, cs in laws.items() for c, w in cs.items() if not w))
    print("check by hand:", *check, sep="\n  ")


if __name__ == "__main__":
    main()
