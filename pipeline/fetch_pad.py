# /// script
# requires-python = ">=3.11"
# dependencies = ["duckdb>=1.1"]
# ///
"""
Download the City's address file (PAD, as normalized by NYC Planning for GeoSearch) and save
it as Parquet for build_addresses.py. Ported from SLAM v2 (pipeline/slam_pipeline/padmatch.py
ensure_pad). Skips the 709 MB download when the file's ETag has not changed.

Release: one build uses one NYC Planning release (Data SOP rule 2). PAD is read from Planning
Labs' folder for the release the district lines are on (data/reference/boundaries_wkb/
boundaries.json, written by fetch_boundaries.py), e.g. geosearch-data/26d/, never from "latest",
and the run stops if the file's own `version` differs. The same rule as BetaNYC/bikestat#10.
A cached copy of another release is replaced.

Usage: fetch_pad.py [CACHE_DIR] [--release 26d]   (default data/cache/pad) -> CACHE_DIR/pad.parquet
"""
import argparse
import json
import pathlib
import urllib.request

import duckdb

ROOT = pathlib.Path(__file__).resolve().parent.parent
PAD_URL = ("https://planninglabs.nyc3.digitaloceanspaces.com/geosearch-data/{release}/"
           "labs-geosearch-pad-normalized.csv")
BOUNDARIES = ROOT / "data/reference/boundaries_wkb/boundaries.json"


def district_release(path: pathlib.Path = BOUNDARIES) -> str:
    """The NYC Planning release the district lines are on (fetch_boundaries.py records it)."""
    return json.loads(path.read_text())["release"].lower()


def pad_url(release: str) -> str:
    return PAD_URL.format(release=release.lower())


def check_release(version: str | None, release: str) -> None:
    if (version or "").lower() != release.lower():
        raise SystemExit(f"PAD is release {version!r}, but the district lines are {release!r}; "
                         "one build uses one NYC Planning release (Data SOP rule 2)")
USER_AGENT = "BetaNYC-crash-mapper-prototype/0.1"


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("cache", nargs="?", default=str(ROOT / "data/cache/pad"))
    ap.add_argument("--release", help="NYC Planning release (default: the district lines' release)")
    args = ap.parse_args()
    release = (args.release or district_release()).lower()
    url = pad_url(release)
    cache = pathlib.Path(args.cache)
    cache.mkdir(parents=True, exist_ok=True)
    pq, meta_p = cache / "pad.parquet", cache / "pad.json"
    meta = json.loads(meta_p.read_text()) if meta_p.exists() else {}
    req = urllib.request.Request(url, method="HEAD", headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=60) as r:
        etag, modified = r.headers.get("ETag"), r.headers.get("Last-Modified")
    if pq.exists() and meta.get("etag") == etag and meta.get("release") == release:
        print(f"PAD {release} unchanged ({modified}); using {pq}")
        return
    csv = cache / "pad.csv.part"
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=600) as r, open(csv, "wb") as f:
        while chunk := r.read(1 << 20):
            f.write(chunk)
    duckdb.connect().execute(f"""COPY (
        SELECT upper(trim(number)) AS num, upper(trim(street)) AS street, zipcode,
               lon::DOUBLE AS lon, lat::DOUBLE AS lat,
               json_extract_string(addendum_json_pad, '$.bin') AS bin,
               json_extract_string(addendum_json_pad, '$.bbl') AS bbl,
               json_extract_string(addendum_json_pad, '$.version') AS version
        FROM read_csv('{csv}', all_varchar = true) WHERE number IS NOT NULL AND number <> ''
    ) TO '{pq}' (FORMAT parquet)""")
    csv.unlink()  # the download; the Parquet copy replaces it
    versions = [r[0] for r in duckdb.connect().execute(f"SELECT DISTINCT version FROM read_parquet('{pq}')").fetchall()]
    if len(versions) != 1:
        raise SystemExit(f"PAD file holds versions {versions}; expected one")
    check_release(versions[0], release)
    meta_p.write_text(json.dumps({"url": url, "release": release, "version": versions[0], "etag": etag,
                                  "last_modified": modified}, indent=1))
    print(f"PAD {versions[0]} downloaded ({modified}); wrote {pq}")


if __name__ == "__main__":
    main()
