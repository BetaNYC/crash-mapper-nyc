# /// script
# requires-python = ">=3.11"
# dependencies = ["duckdb>=1.1"]
# ///
"""
Refresh the district tables from NYC Planning's own lines on NYC Open Data, all from one
release (#82). The same datasets BetaNYC's BoardStat uses (BetaNYC/BoardStat#173, #174):

  table                 dataset     id field            what
  nyc_city_council      872g-cjhh   coundist            City Council Districts (51)
  nyc_community_board   5crt-au7u   boro_cd             Community Districts (59 + 12 Joint Interest Areas)
  nyc_neighborhood      9nt8-h7nd   ntaname             2020 Neighborhood Tabulation Areas (262)
  nyc_nypd_precinct     y76i-bdw7   precinct            Police Precincts
  nyc_senate            afns-vxeu   st_sen_dist         State Senate Districts (28, lines of 2022)
  nyc_assembly          5yfv-9hkp   assembly_district   State Assembly Districts (65)

Every dataset says "Current version: <release>" in its description (read from
/api/views/<id>.json, https://dev.socrata.com/docs/endpoints). The script stops if any of
them is on a release other than --release, so the tables never mix releases; to move to a
newer release, rerun with --release set to it. NYC Planning publishes these clipped to the
shoreline (the Senate and Assembly descriptions say so; the others are DCP's clipped files).

Neighborhoods keep their name as the identifier (text), as CHEKPEDS's table did, so the
crash table's `neighborhood` column stays a name. 2020 NTA names are unique (checked here).

Writes data/reference/boundaries_wkb/<table>.csv in the shape build.py reads (the_geom as hex
WKB in WGS 84, cartodb_id, identifier) and boundaries.json (dataset, release, rowsUpdatedAt,
count). The portal's GeoJSON is already WGS 84 at full precision; nothing in the lines is
changed. Congress (j3u5-usz2) is not fetched: Crash Mapper has no congressional layer.

Polite to the portal: one request at a time, at least 2 s apart, an app token when
SOCRATA_APP_TOKEN is set (https://dev.socrata.com/docs/app-tokens), Retry-After honored on
429/503, capped backoff.

Usage: uv run pipeline/fetch_boundaries.py [--release 26c]
"""
import argparse
import datetime as dt
import email.utils
import json
import os
import pathlib
import random
import re
import subprocess
import sys
import tempfile
import time

import duckdb

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "data/reference/boundaries_wkb"
PORTAL = "https://data.cityofnewyork.us"
RELEASE = "26c"

# table: (dataset id, id field, words the dataset's name must contain, numeric id?)
LAYERS = {
    "nyc_city_council": ("872g-cjhh", "coundist", "City Council Districts", True),
    "nyc_community_board": ("5crt-au7u", "boro_cd", "Community Districts", True),
    "nyc_neighborhood": ("9nt8-h7nd", "ntaname", "Neighborhood Tabulation Areas", False),
    "nyc_nypd_precinct": ("y76i-bdw7", "precinct", "Police Precincts", True),
    "nyc_senate": ("afns-vxeu", "st_sen_dist", "State Senate Districts", True),
    "nyc_assembly": ("5yfv-9hkp", "assembly_district", "State Assembly Districts", True),
}

MIN_GAP = 2.0
RETRY_AFTER_CAP = 300.0
TRIES = 6


def log(event: str, **kw) -> None:
    rec = {"ts": dt.datetime.now(dt.UTC).isoformat(timespec="seconds"), "script": "fetch_boundaries", "event": event, **kw}
    print(json.dumps(rec), file=sys.stderr)


def retry_after(headers) -> float | None:
    """Seconds asked for by Retry-After (a delay or an HTTP date, RFC 9110 10.2.3), or None."""
    raw = (headers.get("Retry-After") or "").strip() if headers else ""
    if not raw:
        return None
    if raw.isdigit():
        return float(raw)
    try:
        when = email.utils.parsedate_to_datetime(raw)
    except (TypeError, ValueError):
        return None
    if when.tzinfo is None:
        when = when.replace(tzinfo=dt.UTC)
    return max(0.0, (when - dt.datetime.now(dt.UTC)).total_seconds())


class Portal:
    """GET through curl (the system's certificates, as fetch_soda.sh), with pacing and retries.

    Retries 429, 5xx and network errors (curl exit codes 5-7, 18, 28, 35, 52, 55, 56); any
    other HTTP status, or a certificate error, stops the run.
    """

    NET_RETRY = frozenset({5, 6, 7, 18, 28, 35, 52, 55, 56})

    def __init__(self, token: str | None):
        self.headers = ["-H", "User-Agent: BetaNYC-crash-mapper-nyc"]
        if token:
            self.headers += ["-H", f"X-App-Token: {token}"]
        self.last = 0.0

    def get(self, path: str) -> bytes:
        url = PORTAL + path
        with tempfile.TemporaryDirectory() as tmp:
            body, head = pathlib.Path(tmp) / "body", pathlib.Path(tmp) / "head"
            for attempt in range(1, TRIES + 1):
                wait = self.last + MIN_GAP - time.monotonic()
                if wait > 0:
                    time.sleep(wait)
                self.last = time.monotonic()
                r = subprocess.run(["curl", "-sS", "-L", "--max-time", "180", *self.headers, "-o", str(body),
                                    "-D", str(head), "-w", "%{http_code}", url], capture_output=True, text=True, check=False)
                asked = None
                if r.returncode == 0:
                    code = int(r.stdout.strip() or 0)
                    if code == 200:
                        return body.read_bytes()
                    if code != 429 and code < 500:
                        raise SystemExit(f"{url} returned HTTP {code}: {body.read_bytes()[:300]!r}")
                    if code in (429, 503):
                        asked = retry_after(parse_headers(head.read_text(errors="replace")))
                    err = f"HTTP {code}"
                elif r.returncode in self.NET_RETRY:
                    err = f"curl exit {r.returncode}: {r.stderr.strip()[:200]}"
                else:
                    raise SystemExit(f"{url}: curl exit {r.returncode}: {r.stderr.strip()[:300]}")
                if attempt == TRIES:
                    raise SystemExit(f"giving up on {url} after {TRIES} tries: {err}")
                sleep = min(RETRY_AFTER_CAP, asked) if asked is not None else min(120, 2**attempt) + random.uniform(0, 1)
                log("retry", url=url, attempt=attempt, error=err, wait_s=round(sleep, 1))
                time.sleep(sleep)
        raise AssertionError("unreachable")


def parse_headers(text: str) -> dict:
    """The last response's headers from curl -D (after redirects), lower-cased names kept as sent."""
    blocks = [b for b in re.split(r"\r?\n\r?\n", text) if b.strip()]
    out = {}
    for line in (blocks[-1].splitlines()[1:] if blocks else []):
        k, _, v = line.partition(":")
        out[k.strip().title()] = v.strip()
    return out


def release_of(meta: dict) -> str | None:
    """'Current version: 26c' in the dataset's description."""
    m = re.search(r"Current version:\s*(\d{2}[a-z])\b", meta.get("description") or "", re.IGNORECASE)
    return m.group(1).lower() if m else None


def check_meta(table: str, meta: dict, want: str) -> str:
    ds, field, name, _ = LAYERS[table]
    fields = {c.get("fieldName") for c in meta.get("columns", [])}
    if field not in fields or "the_geom" not in fields:
        raise SystemExit(f"{ds} ({meta.get('name')!r}) has no {field!r} or the_geom; read its data dictionary before trusting it")
    if name.lower() not in (meta.get("name") or "").lower():
        raise SystemExit(f"{ds} is now named {meta.get('name')!r}, expected {name!r}; check the portal")
    rel = release_of(meta)
    if rel != want:
        raise SystemExit(f"{ds} ({name}) is on release {rel!r}, not {want!r}. Rerun with --release {rel} "
                         "only once every layer is on it, so the tables never mix releases.")
    return rel


def write_table(con: duckdb.DuckDBPyConnection, table: str, geojson: pathlib.Path) -> dict:
    ds, field, _, numeric = LAYERS[table]
    ident = f'CAST(CAST("{field}" AS INTEGER) AS VARCHAR)' if numeric else f'trim("{field}")'
    order = f'CAST("{field}" AS INTEGER)' if numeric else f'trim("{field}")'
    con.execute(f"CREATE OR REPLACE TABLE t AS SELECT {ident} AS identifier, {order} AS o, geom FROM ST_Read('{geojson}')")
    n, ids, empty, bad = con.execute(
        "SELECT count(*), count(DISTINCT identifier), count(*) FILTER (WHERE geom IS NULL OR ST_IsEmpty(geom)),"
        " count(*) FILTER (WHERE identifier IS NULL OR identifier = '') FROM t").fetchone()
    if n == 0 or empty or bad:
        raise SystemExit(f"{ds}: {n} features, {empty} without a shape, {bad} without an id; not writing {table}")
    if ids != n:
        raise SystemExit(f"{ds}: {n} features but {ids} distinct {field}; one row per district was expected")
    out = OUT / f"{table}.csv"
    con.execute(f"""
      COPY (SELECT ST_AsHEXWKB(geom) AS the_geom,
                   CAST(row_number() OVER (ORDER BY o) AS INTEGER) AS cartodb_id, identifier
            FROM t ORDER BY cartodb_id) TO '{out}' (HEADER, DELIMITER ',')""")
    return {"features": n}


BORO_PREFIX = {"MN": 1, "BX": 2, "BK": 3, "QN": 4, "SI": 5}
JIA_RE = re.compile(r"^([A-Z]{2})\d{2} (.+) \(JIA (\d{2}) (Approximation|Equivalent)\)$")


def jia_names(con: duckdb.DuckDBPyConnection, geojson: pathlib.Path) -> dict:
    """Names of the Joint Interest Areas (parks, airports: community district numbers above 18),
    from NYC Planning's own Community District Tabulation Area names in the NTA layer, e.g.
    'MN64 Central Park (JIA 64 Equivalent)' -> {'164': {'name': 'Central Park', ...}}. The
    community district layer (5crt-au7u) has no name field. 'Approximation' means the CDTA's
    tract-built shape is close to, not the same as, the JIA."""
    out = {}
    for cdta, name in con.execute(f"SELECT DISTINCT cdta2020, cdtaname FROM ST_Read('{geojson}')").fetchall():
        m = JIA_RE.match((name or "").strip())
        if m and m.group(1) in BORO_PREFIX:
            out[str(BORO_PREFIX[m.group(1)] * 100 + int(m.group(3)))] = {
                "name": m.group(2), "cdta": cdta, "match": m.group(4).lower()}
    if not out:
        raise SystemExit("9nt8-h7nd: no 'JIA nn' names in cdtaname; read the data dictionary before trusting it")
    return dict(sorted(out.items()))


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--release", default=RELEASE, help=f"NYC Planning release every layer must be on (default {RELEASE})")
    args = ap.parse_args()
    want = args.release.lower()
    token = (os.environ.get("SOCRATA_APP_TOKEN") or "").strip() or None
    log("start", release=want, app_token="set" if token else "unset")
    portal = Portal(token)

    # Every layer's metadata first, so a mixed release stops the run before anything is written.
    metas = {t: json.loads(portal.get(f"/api/views/{LAYERS[t][0]}.json")) for t in LAYERS}
    for t, m in metas.items():
        check_meta(t, m, want)

    con = duckdb.connect()
    con.execute("INSTALL spatial; LOAD spatial;")
    record = {"release": want, "publisher": "NYC Department of City Planning, on NYC Open Data",
              "fetched": dt.date.today().isoformat(), "layers": {}}
    with tempfile.TemporaryDirectory() as tmp:
        for t, (ds, field, name, _) in LAYERS.items():
            gj = pathlib.Path(tmp) / f"{ds}.geojson"
            body = portal.get(f"/resource/{ds}.geojson?$limit=5000")
            doc = json.loads(body)
            if doc.get("type") != "FeatureCollection" or not doc.get("features"):
                raise SystemExit(f"{ds} did not return a GeoJSON FeatureCollection")
            gj.write_bytes(body)
            info = write_table(con, t, gj)
            if t == "nyc_neighborhood":
                record["jia_names"] = jia_names(con, gj)
            meta = metas[t]
            record["layers"][t] = {
                "dataset": ds, "name": meta["name"], "id_field": field,
                "url": f"{PORTAL}/d/{ds}",
                "rowsUpdatedAt": dt.datetime.fromtimestamp(meta["rowsUpdatedAt"], dt.UTC).isoformat(timespec="seconds"),
                **info,
            }
            log("wrote", table=t, dataset=ds, features=info["features"])
    ids = {r[0] for r in con.execute(
        f"SELECT identifier FROM read_csv('{OUT / 'nyc_community_board.csv'}', all_varchar=true)"
        " WHERE CAST(identifier AS INTEGER) % 100 > 18").fetchall()}
    unnamed = sorted(ids - set(record.get("jia_names", {})))
    if unnamed:  # not fatal: the site falls back to the number
        log("jia_without_name", ids=unnamed)
    (OUT / "boundaries.json").write_text(json.dumps(record, indent=1) + "\n")
    log("done", release=want, tables=len(LAYERS))


if __name__ == "__main__":
    main()
