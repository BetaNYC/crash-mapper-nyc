# /// script
# requires-python = ">=3.11"
# dependencies = ["duckdb>=1.1"]
# ///
"""
Download the City's address file (PAD, as normalized by NYC Planning for GeoSearch) and save
it as Parquet for build_addresses.py. Ported from SLAM v2 (pipeline/slam_pipeline/padmatch.py
ensure_pad). Skips the 709 MB download when the file's ETag has not changed.

Usage: fetch_pad.py [CACHE_DIR]   (default data/cache/pad) -> CACHE_DIR/pad.parquet
"""
import json
import pathlib
import sys
import urllib.request

import duckdb

ROOT = pathlib.Path(__file__).resolve().parent.parent
PAD_URL = ("https://planninglabs.nyc3.digitaloceanspaces.com/geosearch-data/latest/"
           "labs-geosearch-pad-normalized.csv")
USER_AGENT = "BetaNYC-crash-mapper-prototype/0.1"


def main() -> None:
    cache = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "data/cache/pad"
    cache.mkdir(parents=True, exist_ok=True)
    pq, meta_p = cache / "pad.parquet", cache / "pad.json"
    meta = json.loads(meta_p.read_text()) if meta_p.exists() else {}
    req = urllib.request.Request(PAD_URL, method="HEAD", headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=60) as r:
        etag, modified = r.headers.get("ETag"), r.headers.get("Last-Modified")
    if pq.exists() and meta.get("etag") == etag:
        print(f"PAD unchanged ({modified}); using {pq}")
        return
    csv = cache / "pad.csv.part"
    req = urllib.request.Request(PAD_URL, headers={"User-Agent": USER_AGENT})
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
    meta_p.write_text(json.dumps({"url": PAD_URL, "etag": etag, "last_modified": modified}, indent=1))
    print(f"PAD downloaded ({modified}); wrote {pq}")


if __name__ == "__main__":
    main()
