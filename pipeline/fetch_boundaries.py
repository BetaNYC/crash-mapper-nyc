# /// script
# requires-python = ">=3.11"
# dependencies = ["duckdb>=1.1"]
# ///
"""
Refresh the district tables from NYC Planning's own district files, all from one release
(#82). Since 2026-12-06 they come from NYC Planning's Bytes of the Big Apple downloads, the same
files BetaNYC's Boundaries Map reads (nyc-boundaries scripts/generate_all_bounds.py), because
Planning posted release 26d there on 2026-11-12 while the copies on NYC Open Data still read 26c
(Noel, 2026-12-06: take the newest release now, one release for the whole build).

  table                 Bytes file            id field    what
  nyc_city_council      nycc_<release>.zip    CounDist    City Council Districts (51)
  nyc_community_board   nycd_<release>.zip    BoroCD      Community Districts (59 + 12 Joint Interest Areas)
  nyc_neighborhood      nynta2020_<release>   NTAName     2020 Neighborhood Tabulation Areas (262)
  nyc_nypd_precinct     nypp_<release>.zip    Precinct    Police Precincts (78)
  nyc_senate            nyss_<release>.zip    StSenDist   State Senate Districts (28, lines of 2022)
  nyc_assembly          nyad_<release>.zip    AssemDist   State Assembly Districts (65)

These are the shoreline-clipped files (Planning also posts "wi", water-included, versions; not
used). Each zip holds an Esri shapefile in NY State Plane Long Island, US feet (EPSG:2263, its
.prj), with an ArcGIS metadata file whose <resEd> names the release ("26D"). The script stops
if any file's <resEd> is not --release, if a field is missing, or if a layer has a repeated or
empty id, so the tables never mix releases (the Data SOP rule 2). The lines are reprojected to
WGS 84 (EPSG:4326, longitude first) and otherwise not changed.

The same layers on NYC Open Data (dataset ids in OPEN_DATA) are named in boundaries.json so a
reader can find the catalog entry; `--check` reads their "Current version" line and HEADs the
Bytes zips for this release and the next one, prints both, and changes nothing.

Neighborhoods keep their name as the identifier (text), as CHEKPEDS's table did, so the crash
table's `neighborhood` column stays a name. Each NTA's borough is NYC Planning's own BoroName,
written to boundaries.json (`nta_boroughs`) for the label "Name (Borough)" (#95, Data SOP rule 1).
The script stops if two NTAs share a name.

Writes data/reference/boundaries_wkb/<table>.csv in the shape build.py reads (the_geom as hex
WKB in WGS 84, cartodb_id, identifier) and boundaries.json (release, files, Last-Modified, ETag,
counts, NTA boroughs, Joint Interest Area names).

Polite to nyc.gov: the zips are cached in data/cache/bytes/ and downloaded once per release
(about 1 MB each), one request at a time, 2 s apart, through curl.

Usage: uv run pipeline/fetch_boundaries.py [--release 26d] [--check]
"""
import argparse
import datetime as dt
import json
import os
import pathlib
import re
import subprocess
import sys
import time
import zipfile

import duckdb

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import soda  # noqa: E402

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "data/reference/boundaries_wkb"
CACHE = ROOT / "data/cache/bytes"
RELEASE = "26d"
BYTES = "https://s-media.nyc.gov/agencies/dcp/assets/files/zip/data-tools/bytes"
PUBLISHER = "NYC Department of City Planning, Bytes of the Big Apple"
MIN_GAP = 2.0

# table: (Bytes folder, file stem, id field, numeric id?)
LAYERS = {
    "nyc_city_council": ("city-council", "nycc", "CounDist", True),
    "nyc_community_board": ("community-districts", "nycd", "BoroCD", True),
    "nyc_neighborhood": ("neighborhood-tabulation-areas", "nynta2020", "NTAName", False),
    "nyc_nypd_precinct": ("police-precincts", "nypp", "Precinct", True),
    "nyc_senate": ("state-senate", "nyss", "StSenDist", True),
    "nyc_assembly": ("state-assembly", "nyad", "AssemDist", True),
}
# The same layers on NYC Open Data (named in boundaries.json; read by --check only).
OPEN_DATA = {
    "nyc_city_council": "872g-cjhh", "nyc_community_board": "5crt-au7u", "nyc_neighborhood": "9nt8-h7nd",
    "nyc_nypd_precinct": "y76i-bdw7", "nyc_senate": "afns-vxeu", "nyc_assembly": "5yfv-9hkp",
}
# NYC Planning's page for each layer (checked 2026-12-06).
PAGES = {
    "nyc_city_council": "city-council", "nyc_community_board": "community-districts",
    "nyc_neighborhood": "neighborhood-tabulation-areas", "nyc_nypd_precinct": "police-precincts",
    "nyc_senate": "state-senate", "nyc_assembly": "state-assembly",
}
PAGE_ROOT = "https://www.nyc.gov/content/planning/pages/resources/datasets/"


def log(event: str, **kw) -> None:
    soda.log("fetch_boundaries", event, **kw)


def zip_url(table: str, release: str) -> str:
    folder, stem, _, _ = LAYERS[table]
    return f"{BYTES}/{folder}/{stem}_{release.lower()}.zip"


def next_release(release: str) -> str:
    """NYC Planning names four releases a year, a to d (26d -> 27a)."""
    y, q = int(release[:2]), release[2].lower()
    return f"{y + 1:02d}a" if q == "d" else f"{y:02d}{chr(ord(q) + 1)}"


def parse_headers(text: str) -> dict:
    return soda.parse_headers(text)


class Bytes:
    """Downloads from nyc.gov through curl, one at a time, MIN_GAP apart."""

    def __init__(self, run=subprocess.run, sleep=time.sleep, clock=time.monotonic):
        self.run, self.sleep, self.clock, self.last = run, sleep, clock, -1e9

    def _pace(self):
        wait = self.last + MIN_GAP - self.clock()
        if wait > 0:
            self.sleep(wait)
        self.last = self.clock()

    def head(self, url: str) -> dict:
        self._pace()
        r = self.run(["curl", "-sS", "-I", "-L", "--max-time", "60", "-A", "BetaNYC-crash-mapper-nyc", url],
                     capture_output=True, text=True, check=False)
        status = re.findall(r"^HTTP/\S+ (\d{3})", r.stdout or "", re.M)
        h = parse_headers(r.stdout or "")
        return {"status": int(status[-1]) if status else None, "last_modified": h.get("Last-Modified"), "etag": h.get("Etag")}

    def get(self, url: str, dest: pathlib.Path) -> dict:
        self._pace()
        part = dest.with_suffix(".part")
        head = dest.with_suffix(".headers")
        r = self.run(["curl", "-sS", "-f", "-L", "--max-time", "300", "--retry", "3", "--retry-delay", "5",
                      "-A", "BetaNYC-crash-mapper-nyc", "-D", str(head), "-o", str(part), url],
                     capture_output=True, text=True, check=False)
        if r.returncode != 0:
            raise SystemExit(f"{url}: curl exit {r.returncode}: {(r.stderr or '').strip()[:300]}")
        part.replace(dest)
        h = parse_headers(head.read_text(errors="replace"))
        return {"last_modified": h.get("Last-Modified"), "etag": h.get("Etag")}


def edition(zpath: pathlib.Path, stem: str) -> str | None:
    """The release named in the shapefile's ArcGIS metadata, <resEd>26D</resEd>."""
    with zipfile.ZipFile(zpath) as z:
        xml = next((n for n in z.namelist() if n.endswith(f"{stem}.shp.xml")), None)
        if not xml:
            return None
        m = re.search(r"<resEd>\s*([0-9]{2}[A-Za-z])\s*</resEd>", z.read(xml).decode("utf-8", "replace"))
    return m.group(1).lower() if m else None


def shp_path(zpath: pathlib.Path, stem: str) -> str:
    with zipfile.ZipFile(zpath) as z:
        shp = next((n for n in z.namelist() if n.endswith(f"/{stem}.shp") or n == f"{stem}.shp"), None)
    if not shp:
        raise SystemExit(f"{zpath.name} has no {stem}.shp")
    return f"/vsizip/{zpath}/{shp}"


def load(con: duckdb.DuckDBPyConnection, table: str, zpath: pathlib.Path, release: str) -> str:
    """Read one layer into table `t` (identifier, o, geom in WGS 84) after checking its release
    and fields. Returns the path DuckDB read."""
    _, stem, field, numeric = LAYERS[table]
    rel = edition(zpath, stem)
    if rel != release.lower():
        raise SystemExit(f"{zpath.name} says release {rel!r} in its metadata, not {release!r}; "
                         "one build uses one release (Data SOP rule 2)")
    path = shp_path(zpath, stem)
    fields = {r[0] for r in con.execute(f"DESCRIBE SELECT * FROM ST_Read('{path}')").fetchall()}
    if field not in fields:
        raise SystemExit(f"{zpath.name} has no {field!r} (fields: {sorted(fields)}); read NYC Planning's metadata first")
    ident = f'CAST(CAST("{field}" AS INTEGER) AS VARCHAR)' if numeric else f'trim("{field}")'
    order = f'CAST("{field}" AS INTEGER)' if numeric else f'trim("{field}")'
    con.execute(f"""CREATE OR REPLACE TABLE t AS
      SELECT {ident} AS identifier, {order} AS o, * EXCLUDE (geom),
             ST_Transform(geom, 'EPSG:2263', 'EPSG:4326', always_xy := true) AS geom
      FROM ST_Read('{path}')""")
    return path


def check_table(con: duckdb.DuckDBPyConnection, table: str) -> int:
    """How many features table `t` has; stops on a repeated or empty id, or an empty shape."""
    n, ids, empty, bad = con.execute(
        "SELECT count(*), count(DISTINCT identifier), count(*) FILTER (WHERE geom IS NULL OR ST_IsEmpty(geom)),"
        " count(*) FILTER (WHERE identifier IS NULL OR identifier = '') FROM t").fetchone()
    if n == 0 or empty or bad:
        raise SystemExit(f"{table}: {n} features, {empty} without a shape, {bad} without an id; not writing")
    if ids != n:
        raise SystemExit(f"{table}: {n} features but {ids} distinct ids; one row per district was expected")
    return n


def write_table(con: duckdb.DuckDBPyConnection, table: str) -> dict:
    """Write table `t` as data/reference/boundaries_wkb/<table>.csv, after check_table."""
    n = check_table(con, table)
    out = OUT / f"{table}.csv"
    con.execute(f"""
      COPY (SELECT ST_AsHEXWKB(geom) AS the_geom,
                   CAST(row_number() OVER (ORDER BY o) AS INTEGER) AS cartodb_id, identifier
            FROM t ORDER BY cartodb_id) TO '{out}' (HEADER, DELIMITER ',')""")
    return {"features": n}


BORO_PREFIX = {"MN": 1, "BX": 2, "BK": 3, "QN": 4, "SI": 5}
JIA_RE = re.compile(r"^([A-Z]{2})\d{2} (.+) \(JIA (\d{2}) (Approximation|Equivalent)\)$")


def jia_names(con: duckdb.DuckDBPyConnection) -> dict:
    """Names of the Joint Interest Areas (parks, airports: community district numbers above 18),
    from NYC Planning's own Community District Tabulation Area names in the NTA layer (table `t`),
    e.g. 'MN64 Central Park (JIA 64 Equivalent)' -> {'164': {'name': 'Central Park', ...}}. The
    community district layer has no name field. 'Approximation' means the CDTA's tract-built
    shape is close to, not the same as, the JIA."""
    out = {}
    for cdta, name in con.execute('SELECT DISTINCT "CDTA2020", "CDTAName" FROM t').fetchall():
        m = JIA_RE.match((name or "").strip())
        if m and m.group(1) in BORO_PREFIX:
            out[str(BORO_PREFIX[m.group(1)] * 100 + int(m.group(3)))] = {
                "name": m.group(2), "cdta": cdta, "match": m.group(4).lower()}
    if not out:
        raise SystemExit("nynta2020: no 'JIA nn' names in CDTAName; read NYC Planning's metadata first")
    return dict(sorted(out.items()))


BOROUGHS = {"Manhattan", "Bronx", "Brooklyn", "Queens", "Staten Island"}


def nta_boroughs(con: duckdb.DuckDBPyConnection) -> dict:
    """{NTA name: borough} from NYC Planning's BoroName (table `t`, the NTA layer). Stops if a
    name repeats or a borough is not one of the five (#95)."""
    rows = con.execute('SELECT identifier, trim("BoroName") FROM t ORDER BY 1').fetchall()
    names = [r[0] for r in rows]
    if len(set(names)) != len(names):
        raise SystemExit("two NTAs share a name; the name can no longer be the identifier")
    odd = sorted({b for _, b in rows} - BOROUGHS)
    if odd:
        raise SystemExit(f"NTA BoroName values not one of the five boroughs: {odd}")
    return dict(rows)


def release_of(meta: dict) -> str | None:
    """'Current version: 26c' in an NYC Open Data dataset's description."""
    m = re.search(r"Current version:\s*(\d{2}[a-z])\b", meta.get("description") or "", re.IGNORECASE)
    return m.group(1).lower() if m else None


def check(release: str, bytes_: Bytes, portal: soda.Portal) -> dict:
    """Which release NYC Open Data and NYC Planning's Bytes page carry, for each layer. Changes
    nothing. Used by rebuild-intersections.yml's monthly check."""
    nxt = next_release(release)
    out = {"built": release, "next": nxt, "layers": {}}
    for t in LAYERS:
        meta = portal.meta(OPEN_DATA[t])
        out["layers"][t] = {
            "open_data": release_of(meta),
            f"bytes_{release}": bytes_.head(zip_url(t, release))["status"],
            f"bytes_{nxt}": bytes_.head(zip_url(t, nxt))["status"],
        }
    out["newer_on_bytes"] = all(v[f"bytes_{nxt}"] == 200 for v in out["layers"].values())
    return out


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--release", default=RELEASE, help=f"NYC Planning release every layer must be on (default {RELEASE})")
    ap.add_argument("--check", action="store_true", help="report which release Open Data and Bytes carry; change nothing")
    args = ap.parse_args()
    want = args.release.lower()
    if not re.fullmatch(r"\d{2}[a-d]", want):
        raise SystemExit(f"--release {args.release!r}: expected two digits and a letter a-d, e.g. 26d")
    b = Bytes()
    if args.check:
        rep = check(want, b, soda.Portal(soda.token_from_env(), "fetch_boundaries"))
        print(json.dumps(rep, indent=1))
        return
    log("start", release=want)
    CACHE.mkdir(parents=True, exist_ok=True)
    files = {}
    for t, (_, stem, _, _) in LAYERS.items():
        z = CACHE / f"{stem}_{want}.zip"
        info_p = z.with_suffix(".json")
        if z.exists() and info_p.exists():
            info = json.loads(info_p.read_text())
            log("cached", file=z.name)
        else:
            info = {"url": zip_url(t, want), **b.get(zip_url(t, want), z), "downloaded": dt.datetime.now(dt.UTC).isoformat(timespec="seconds")}
            info_p.write_text(json.dumps(info, indent=1))
            log("downloaded", file=z.name, bytes=z.stat().st_size)
        files[t] = (z, info)

    con = duckdb.connect()
    con.execute("INSTALL spatial; LOAD spatial;")
    record = {"release": want, "publisher": PUBLISHER,
              "source": "NYC Planning's Bytes of the Big Apple district files (shoreline-clipped)",
              "fetched": dt.date.today().isoformat(), "layers": {}}
    # Every layer is read and checked (release, ids, shapes, NTA boroughs, JIA names) before any
    # table is written, so a failed check writes nothing and the CSVs never mix releases (QA,
    # 2026-12-06: the per-table checks used to run between writes).
    staged = {}
    for t, (z, info) in files.items():
        load(con, t, z, want)
        check_table(con, t)
        if t == "nyc_neighborhood":
            record["jia_names"] = jia_names(con)
            record["nta_boroughs"] = nta_boroughs(con)
        con.execute(f"CREATE OR REPLACE TABLE staged_{t} AS SELECT * FROM t")
        staged[t] = info
    for t, info in staged.items():
        con.execute(f"CREATE OR REPLACE TABLE t AS SELECT * FROM staged_{t}")
        res = write_table(con, t)
        folder, stem, field, _ = LAYERS[t]
        record["layers"][t] = {
            "file": f"{stem}_{want}.zip", "url": info["url"], "page": PAGE_ROOT + PAGES[t],
            "id_field": field, "last_modified": info.get("last_modified"), "etag": info.get("etag"),
            "open_data": OPEN_DATA[t], **res,
        }
        log("wrote", table=t, features=res["features"])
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
