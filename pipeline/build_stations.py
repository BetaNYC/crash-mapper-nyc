# /// script
# requires-python = ">=3.11"
# dependencies = ["duckdb>=1.1"]
# ///
"""
NYPD precinct station houses, for the map's "NYPD station houses" layer: one point per house, on
its own switch, off by default. To compare by eye with the summons piles; the site shows no
numbers about the houses.

Source: data/reference/nypd_station_houses.json, BetaNYC/bikestat's committed list (main,
checked 2026-12-04): NYPD's precincts page on nyc.gov (78 houses, the 77 numbered precincts and
Central Park), placed by BetaNYC with NYC Planning's Property Address Directory (PAD), building
by building (BIN). BikeStat's pipeline/fetch_station_houses.py reads the page and places them;
this repository does not ask nyc.gov again.

One build uses one NYC Planning release (Data SOP rule 2). BikeStat placed the houses with PAD
26c; this build is on 26d. `--verify PAD_PARQUET` re-checks every house against PAD 26d: the
house's BIN must be in PAD 26d, and the house's point within MAX_M meters of one of that
building's PAD points. Every house that passes is recorded as checked on 26d; one that fails
stops the run (it is never moved by guesswork).

Writes site/static/data/context/station_houses.geojson (precinct, name, address, borough,
page_url, source_url, checked). Stops if the list's PAD release is not the district release.

Usage: uv run pipeline/build_stations.py [--verify data/cache/pad/pad.parquet]
"""
import argparse
import datetime as dt
import json
import math
import pathlib
import sys

import duckdb

ROOT = pathlib.Path(__file__).resolve().parent.parent
REF = ROOT / "data/reference/nypd_station_houses.json"
BOUNDARIES = ROOT / "data/reference/boundaries_wkb/boundaries.json"
OUT = ROOT / "site/static/data/context/station_houses.geojson"
MAX_M = 60.0
KEEP = ("precinct", "name", "address", "borough", "page_url", "source_url", "checked")


def meters(a: tuple[float, float], b: tuple[float, float]) -> float:
    dy = (a[1] - b[1]) * 111320
    dx = (a[0] - b[0]) * 111320 * math.cos(math.radians((a[1] + b[1]) / 2))
    return math.hypot(dx, dy)


def verify(ref: dict, pad_parquet: str, release: str) -> dict:
    """Every house's BIN in PAD `release`, near the house's point. Returns the updated list."""
    con = duckdb.connect()
    versions = [r[0] for r in con.execute(f"SELECT DISTINCT version FROM read_parquet('{pad_parquet}')").fetchall()]
    if [str(v).lower() for v in versions] != [release]:
        sys.exit(f"{pad_parquet} is PAD {versions}, not {release}")
    bins = [h["bin"] for h in ref["houses"]]
    rows = con.execute(f"""SELECT bin, CAST(lon AS DOUBLE), CAST(lat AS DOUBLE) FROM read_parquet('{pad_parquet}')
      WHERE bin IN (SELECT unnest(?)) AND lon IS NOT NULL""", [bins]).fetchall()
    pts: dict[str, list[tuple[float, float]]] = {}
    for b, lon, lat in rows:
        pts.setdefault(b, []).append((lon, lat))
    bad, out = [], []
    for h in ref["houses"]:
        near = min((meters((h["lon"], h["lat"]), p) for p in pts.get(h["bin"], [])), default=None)
        if near is None or near > MAX_M:
            bad.append(f"{h['name']} (BIN {h['bin']}): {'not in PAD' if near is None else f'{near:.0f} m from its building'}")
        out.append({**h, "pad_version": release, "pad_check": {"bin_in_pad": near is not None,
                                                             "distance_m": None if near is None else round(near, 1)}})
    if bad:
        sys.exit(f"{len(bad)} station house(s) fail the PAD {release} check: " + "; ".join(bad))
    return {**ref, "pad_version": release, "pad_url": f"https://planninglabs.nyc3.digitaloceanspaces.com/geosearch-data/{release}/labs-geosearch-pad-normalized.csv",
            "pad_checked": dt.date.today().isoformat(),
            "pad_check": f"Each house's building (BIN) is in PAD {release}, and its point is within {MAX_M:.0f} m of that building's PAD points.",
            "houses": out}


def features(ref: dict) -> dict:
    return {"type": "FeatureCollection", "features": [
        {"type": "Feature", "geometry": {"type": "Point", "coordinates": [h["lon"], h["lat"]]},
         "properties": {k: h.get(k) for k in KEEP}} for h in sorted(ref["houses"], key=lambda h: h["precinct"])]}


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--verify", metavar="PAD_PARQUET", help="re-check every house against this PAD file and update the list")
    args = ap.parse_args()
    release = json.loads(BOUNDARIES.read_text())["release"].lower()
    ref = json.loads(REF.read_text())
    if args.verify:
        ref = verify(ref, args.verify, release)
        REF.write_text(json.dumps(ref, indent=1) + "\n")
        far = max(h["pad_check"]["distance_m"] for h in ref["houses"])
        print(f"{len(ref['houses'])} station houses pass the PAD {release} check (farthest {far} m from its building)")
    if str(ref.get("pad_version")).lower() != release:
        sys.exit(f"{REF.name} was placed with PAD {ref.get('pad_version')}, the district lines are {release}; "
                 f"run with --verify data/cache/pad/pad.parquet")
    if len(ref["houses"]) != 78 or ref.get("unplaced"):
        sys.exit(f"{len(ref['houses'])} houses, unplaced {ref.get('unplaced')}; expected all 78 placed")
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(features(ref)) + "\n")
    print(f"wrote {OUT.relative_to(ROOT)}: {len(ref['houses'])} station houses (PAD {release})")


if __name__ == "__main__":
    main()
