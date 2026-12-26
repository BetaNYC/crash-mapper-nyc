# /// script
# requires-python = ">=3.11"
# dependencies = ["duckdb>=1.1"]
# ///
"""
The small files the site counts from (site/static/data/packs/). No database runs in the browser: the
site loads the few files a question needs and adds them up in plain JavaScript (site/src/lib/data/).

Input: the Parquet files build.py, build_parking.py, build_summons.py and build_addresses.py wrote in
site/static/data. This script asks no server for anything, so it can run on a saved copy of the site.

Output, in packs/<build>/ (.bin: packed columns, pipeline/packed.py; GitHub Pages gzips both kinds).
<build> is a checksum of the input, and meta.json gets it as "build": the site reads one build's folder
only, so a page left open over a new night's data never adds up or joins files of two nights (store.js).
  index.json              the size of every pack, and which community boards each area touches
  <source>/m/YYYY-MM.bin one month      The same rows three times, cut three ways, so any
  <source>/y/YYYY.bin    one year       question reads few bytes: a short range reads months,
  <source>/b/<board>.bin one board      a long one years, a long one in one area its boards.
      sources: hurt (crashes that hurt or killed someone, a quarter of them: all the map's first
      view needs), none (the other crashes), parking (311), summons (NYPD). hurtx, nonex and
      parkingx hold, row for row, what only the CSV download or a pile's card needs
  totals/<borough|citywide>.json   sums per month, vehicles and harm: the totals and the
      contributing factors for any dates and filters, without one crash
  rank/<boundary>.json    the Rank page's 24 months, per area
  address/<000-3ff>.bin  the City's addresses, by house number
  files.json              every file of this build, and its size (check_data.py)
  boundaries/, context/, ix_*.json, parking/meta.json, summons/meta.json   copies, so they are the same night's

Usage: uv run pipeline/build_packs.py [DATA_FOLDER]
"""
import collections
import hashlib
import json
import os
import pathlib
import shutil
import sys
import tempfile
from concurrent.futures import ProcessPoolExecutor

import duckdb

from packed import pack  # the shared core's writer; site/src/lib/core/packed.js reads the files

ROOT = pathlib.Path(__file__).resolve().parent.parent
PEOPLE = [f"number_of_{p}_{h}" for p in ("persons", "pedestrian", "cyclist", "motorist") for h in ("injured", "killed")]
HURT = " OR ".join(f"{p} > 0" for p in PEOPLE)
# bit n of `veh` = VEHICLES[n]; the same order as site/src/lib/data/crashes.js
VEHICLES = ["car", "truck", "motorcycle", "bicycle", "suv", "busvan", "scooter", "other"]
VEH = " | ".join(f"(hasvehicle_{v}::INT << {i})" for i, v in enumerate(VEHICLES))
GEOS = ["borough", "community_board", "city_council", "neighborhood", "nypd_precinct", "assembly", "senate", "intersection"]
# one tuple of text per place, in GEOS order, except the intersections, a list
AREA = """[coalesce(borough, ''), coalesce(community_board::INT::VARCHAR, ''), coalesce(city_council, ''), coalesce(neighborhood, ''),
  coalesce(nypd_precinct::INT::VARCHAR, ''), coalesce(assembly, ''), coalesce(senate::VARCHAR, '')]"""
NO_BOARD = "0"  # the board pack of the places in no community board
BUCKETS = 1024


def dump(path: pathlib.Path, obj) -> int:
    path.parent.mkdir(parents=True, exist_ok=True)
    text = obj if isinstance(obj, bytes) else json.dumps(obj, separators=(",", ":"), ensure_ascii=False).encode()
    path.write_bytes(text)
    return len(text)


def packed(meta: dict, **columns) -> bytes:
    """Columns of whole numbers in the smallest type that holds them. A name ending in _ is saved as
    differences (sorted numbers: smaller after gzip) and read back without the _."""
    out = []
    for name, values in columns.items():
        values = list(values)
        low, high = min(values, default=0), max(values, default=0)
        kind = next(t for t, a, b in (("u8", 0, 255), ("u16", 0, 65535), ("i32", -(2**31), 2**31 - 1)) if a <= low and high <= b)
        out.append((name.removesuffix("_"), kind, values, *(["differences"] if name.endswith("_") else [])))
    return pack({k: list(v) if isinstance(v, Index) else v for k, v in meta.items()}, out)


def ym(i: int) -> str:
    """Months are counted from year 0, so two months subtract: 2026-11 is 2026 * 12 + 10."""
    return f"{i // 12}-{i % 12 + 1:02d}"


def no_gap(what: str, months) -> None:
    """A month between two others with nothing in it was lost on the way: the site would call it a 0. Only the
    newest months may be missing (the City is late with them), so nothing here asks what day it is."""
    if gone := [ym(m) for m in range(min(months), max(months)) if m not in months]:
        sys.exit(f"build_packs.py: {what}: nothing at all in {len(gone)} month(s) that are over: {', '.join(gone[:6])}")


def deltas(values) -> list[int]:
    out, last = [], 0
    for v in values:
        out.append(v - last)
        last = v
    return out


class Index(dict):
    """value -> its place in the list of distinct values."""
    def __call__(self, v) -> int:
        return self.setdefault(v, len(self))


def runs(keys: list) -> list[int]:
    return [len(list(g)) for g in groups(keys)]


def groups(keys):
    group, last = [], object()
    for k in keys:
        if k != last and group:
            yield group
            group = []
        group.append(k)
        last = k
    if group:
        yield group


# ---- a pack: its places (where, and in which areas), then its rows, sorted by place

CRASH_COLS = """lon7, lat7, geom, on_street_name, cross_street_name, area, ix, ym, veh, harm, contributing_factor,
  cartodb_id, socrata_id, minute, zip_code, vehicle_type"""


def crash_pack(rows: list, month: int = 0) -> tuple[bytes, bytes]:
    """The pack the map reads, and the columns only the CSV needs, in the same row order. month: for a pack with no rows."""
    streets, factors, areas, harms, lists = Index(), Index(), Index(), Index(), Index()
    first = min((r[7] for r in rows), default=month)
    places = [g[0] for g in groups([r[:5] for r in rows])]
    at = {r[:5]: areas((*r[5], tuple(r[6] or ()))) for r in rows}
    if len(at) != len(places):
        sys.exit("a pack's rows are not sorted by place")
    main = packed(
        {"from": ym(first), "streets": streets, "factors": factors, "areas": areas, "harms": harms, "lists": lists},
        n=runs([r[:5] for r in rows]), lon_=[p[0] or 0 for p in places], lat_=[p[1] or 0 for p in places],
        nopoint=[i for i, p in enumerate(places) if p[0] is None], off=[i for i, p in enumerate(places) if not p[2]],
        on=[streets(p[3]) for p in places], cross=[streets(p[4]) for p in places], area=[at[p] for p in places],
        month=[r[7] - first for r in rows], veh=[r[8] for r in rows], harm=[harms(tuple(r[9])) for r in rows],
        list=[lists(tuple(factors(x) for x in r[10])) for r in rows])
    zips, vehicles = Index(), Index()
    ids = [r[12] for r in rows]
    hexed = all(len(x) == 32 and x == x.lower() and set(x) <= set("0123456789abcdef") for x in ids)
    extra = packed(
        {"zips": zips, "vehs": vehicles, "socrata": None if hexed else ids},  # hashes as bytes: half the size
        id_=[r[11] for r in rows], minute=[r[13] for r in rows], zip=[zips(r[14]) for r in rows],
        veh=[vehicles(",".join(r[15])) for r in rows], hash=bytes.fromhex("".join(ids)) if hexed else b"")
    return main, extra


def point_pack(rows: list) -> tuple[bytes, bytes | None]:
    """Parking complaints and summonses: counts per point, month and kind. `kind` is the complaint's
    type, or a summons's [vehicle, law, code]. Apart: the addresses, which only a pile's card shows."""
    areas, kinds, addrs = Index(), Index(), Index()
    first = min(r[4] for r in rows)
    places = [g[0] for g in groups([r[:2] for r in rows])]
    at = {r[:2]: areas((*r[2], tuple(r[3] or ()))) for r in rows}
    main = packed(
        {"from": ym(first), "areas": areas, "kinds": kinds},
        n=runs([r[:2] for r in rows]), lon_=[p[0] for p in places], lat_=[p[1] for p in places], area=[at[p] for p in places],
        month=[r[4] - first for r in rows], kind=[kinds(tuple(r[5])) for r in rows], count=[r[6] for r in rows])
    if all(r[7] is None for r in rows):
        return main, None
    return main, packed({"addrs": addrs}, addr=[addrs(r[7] or "") for r in rows])


def write_pack(job: tuple) -> list[tuple]:
    """One pack, in a worker process. Returns (source, cut, key, bytes) per file written."""
    db, out, source, cut, key = job
    con = duckdb.connect(db, read_only=True)
    con.execute("SET threads = 1")
    where = {"m": "ym = ?", "y": "ym // 12 = ?", "b": "board = ? AND geom"}[cut]
    name = ym(key) if cut == "m" else str(key)
    if source in ("hurt", "none"):
        rows = con.execute(f"""SELECT {CRASH_COLS} FROM crash WHERE hurt = {source == 'hurt'} AND {where}
            ORDER BY area[2], lon7, lat7, on_street_name, cross_street_name, geom, ym, cartodb_id""", [key]).fetchall()
    else:
        rows = con.execute(f"""SELECT lon5, lat5, area, ix, ym, kind, n, addr FROM {source} WHERE {where}
            ORDER BY area[2], lon5, lat5, ym, kind""", [key]).fetchall()
    con.close()
    if source in ("hurt", "none") and cut == "m":  # every month has both files, also when one is empty: the first days of a year
        main, extra = crash_pack(rows, key)
    elif not rows:
        return []
    else:
        main, extra = (crash_pack if source in ("hurt", "none") else point_pack)(rows)
    done = [(source, main)]
    # A download reads months or boards, never years, and only months for the crashes that hurt nobody
    # (a rare download, 43 MB more in the site): site/src/lib/data/plan.js.
    if extra and (source == "parking" or cut == "m" or (cut == "b" and source == "hurt")):
        done.append((source + "x", extra))
    return [(s, cut, name, dump(pathlib.Path(out) / s / cut / f"{name}.bin", b)) for s, b in done]


# ---- the tables the packs are cut from

def load_tables(con: duckdb.DuckDBPyConnection, data: pathlib.Path) -> list[str]:
    con.execute(f"""CREATE TABLE crash AS SELECT
        CAST(round(longitude * 1e7) AS INTEGER) AS lon7, CAST(round(latitude * 1e7) AS INTEGER) AS lat7, longitude, latitude,
        has_geom AS geom, on_street_name, cross_street_name, {AREA} AS area, intersections AS ix,
        coalesce(community_board::INT::VARCHAR, '{NO_BOARD}') AS board, year * 12 + month - 1 AS ym, ({VEH}) AS veh,
        [{', '.join(PEOPLE)}] AS harm, ({HURT}) AS hurt, contributing_factor, cartodb_id, socrata_id,
        CAST((day(date_val) - 1) * 1440 + hour(date_val) * 60 + minute(date_val) AS INTEGER) AS minute, zip_code, vehicle_type,
        crash_count, date_val
      FROM read_parquet('{data}/crashes/*.parquet') ORDER BY board, ym""")
    # What the packs take for granted. If the City's file ever breaks one, stop: never publish a wrong number.
    bad = con.execute("""SELECT
        count(*) FILTER (lon7 / 1e7 <> longitude OR lat7 / 1e7 <> latitude) AS "a point with more than 7 decimals",
        count(*) FILTER (crash_count <> 1) AS "a row that is not one crash",
        count(*) FILTER (second(date_val) <> 0) AS "a time with seconds",
        count(*) FILTER (geom AND lon7 IS NULL) AS "a place with no point",
        count(*) FILTER (NOT geom AND (list_reduce(area, lambda a, b: a || b) <> '' OR ix IS NOT NULL)) AS "an area with no place",
        count(*) FILTER (socrata_id LIKE '%,%') AS "a comma in an id",
        count(*) FILTER (harm IS NULL OR list_contains(list_transform(harm, lambda x: x IS NULL OR x < 0), true)) AS "a missing count"
      FROM crash""")
    for col, n in zip([d[0] for d in bad.description], bad.fetchone()):
        if n:
            sys.exit(f"build_packs.py: {n} crashes have {col}")
    # The dates the site offers must be the dates of these rows (a year's file left from an older build).
    meta, n = json.loads((data / "meta.json").read_text()) if (data / "meta.json").exists() else {}, con.execute("SELECT count(*) FROM crash").fetchone()[0]
    if meta.get("rows", n) != n:
        sys.exit(f"build_packs.py: meta.json says {meta['rows']:,} crashes, the files have {n:,}")
    no_gap("crashes", {r[0] for r in con.execute("SELECT DISTINCT ym FROM crash").fetchall()})
    sources = ["hurt", "none"]
    for src, kind, addr in (("parking", "[descriptor]", "addr"),
                            ("summons", "[veh_category, coalesce(chg_law_cd, ''), coalesce(violation_code, '')]", "NULL")):
        if not (data / src / "meta.json").exists():
            print(f"no {src} data; the site says so when the layer is turned on")
            continue
        # A month the layer's list names must be whole: a missing one would show as a month with none.
        layer = json.loads((data / src / "meta.json").read_text())
        listed = {m["month"]: m.get("complaints", m.get("summonses")) for m in layer["months"]}
        found = {f"{y}-{m:02d}": n for y, m, n in con.execute(f"SELECT year, month, sum(n)::INT FROM read_parquet('{data}/{src}/*.parquet') GROUP BY 1, 2").fetchall()}
        if wrong := sorted(m for m in {**listed, **found} if listed.get(m) != found.get(m)):
            sys.exit(f"build_packs.py: {src}: its list and its files differ in {len(wrong)} month(s): {', '.join(wrong[:6])}")
        # not a hole made here: NYPD's files skip it (build_summons.py), and the page says so
        no_gap(src, {int(m[:4]) * 12 + int(m[5:]) - 1 for m in [*found, *layer.get("not_published", [])]})
        con.execute(f"""CREATE TABLE {src} AS SELECT lon5, lat5, {AREA} AS area, CASE WHEN intersection IS NOT NULL THEN [intersection] END AS ix,
            coalesce(community_board::INT::VARCHAR, '{NO_BOARD}') AS board, year * 12 + month - 1 AS ym, {kind} AS kind,
            n, {addr} AS addr, TRUE AS geom
          FROM read_parquet('{data}/{src}/*.parquet') ORDER BY board, ym""")
        sources.append(src)
    return sources


def area_index(con: duckdb.DuckDBPyConnection, sources: list[str]) -> tuple[dict, dict]:
    """areas: {boundary: {id: [vehicles, board, ...]}}: the boards an area's points are in, and which
    vehicle types its crashes had (bits, 0 = none on the chart pages). boards: each board pack's box."""
    tables = ["crash", *sources[2:]]
    points = " UNION ALL ".join(f"""SELECT DISTINCT area, ix, board FROM {t} WHERE geom""" for t in tables)
    areas = {}
    for i, geo in enumerate(GEOS):
        each = "SELECT unnest(ix) AS id, board" if geo == "intersection" else f"SELECT area[{i + 1}] AS id, board"
        rows = con.execute(f"SELECT id, list(DISTINCT board ORDER BY board) FROM ({each} FROM ({points})) WHERE id <> '' GROUP BY 1 ORDER BY 1").fetchall()
        # A neighborhood's crashes in no borough are not in the charts (sqlExcludeBorough).
        extra = "AND area[1] <> ''" if geo == "neighborhood" else ""
        bits = dict(con.execute(f"""SELECT id, bit_or(CASE WHEN veh = 0 THEN 128 ELSE veh END) FROM
            ({each}, veh FROM crash WHERE geom {extra}) WHERE id <> '' GROUP BY 1""").fetchall())
        areas[geo] = {i: [bits.get(i, 0), *b] for i, b in rows}
    boxes = " UNION ALL ".join([
        "SELECT board, lon7 / 1e7 AS x, lat7 / 1e7 AS y FROM crash WHERE geom",
        *[f"SELECT board, lon5 / 1e5, lat5 / 1e5 FROM {t}" for t in tables[1:]]])
    boards = {b: box for b, *box in con.execute(f"SELECT board, min(x), min(y), max(x), max(y) FROM ({boxes}) GROUP BY 1 ORDER BY 1").fetchall()}
    return areas, boards


# ---- sums made ahead of time

FLAGS = " | ".join(f"((harm[{i + 1}] > 0)::INT << {i})" for i in range(len(PEOPLE)))
SUMS = ", ".join(f"sum(harm[{i + 1}])::INT" for i in range(len(PEOPLE)))


def write_totals(con: duckdb.DuckDBPyConnection, out: pathlib.Path) -> None:
    """One row per month, harm flags and vehicle flags: every filter on the map is a choice of rows, so
    their sums are exactly the sums over the crashes."""
    for name in ["citywide", *[r[0] for r in con.execute("SELECT DISTINCT area[1] FROM crash WHERE area[1] <> '' ORDER BY 1").fetchall()]]:
        where, args = ("TRUE", []) if name == "citywide" else ("area[1] = ?", [name])
        rows = con.execute(f"""SELECT ym, ({FLAGS}) AS h, veh, count(*), {SUMS} FROM crash WHERE {where}
            GROUP BY 1, 2, 3 ORDER BY 1, 2, 3""", args).fetchall()
        at = {r[:3]: i for i, r in enumerate(rows)}
        factors = collections.defaultdict(lambda: ([], []))
        for m, h, v, f, n in con.execute(f"""SELECT ym, h, veh, f, count(*) FROM
              (SELECT ym, ({FLAGS}) AS h, veh, unnest(contributing_factor) AS f FROM crash WHERE {where})
              GROUP BY ALL ORDER BY f, ym, h, veh""", args).fetchall():
            factors[f][0].append(at[m, h, v])
            factors[f][1].append(n)
        cols = list(zip(*rows))
        dump(out / "totals" / f"{name}.json", {
            "from": ym(rows[0][0]), "month": [m - rows[0][0] for m in cols[0]], "flags": cols[1], "veh": cols[2], "crashes": cols[3],
            "sums": cols[4:], "factors": {f: [deltas(i), n] for f, (i, n) in factors.items()}})


def write_rank(con: duckdb.DuckDBPyConnection, out: pathlib.Path) -> None:
    """The Rank page's months: 24 before the newest month with a crash of the vehicles picked, so the
    file starts 24 before the vehicle type whose newest month is oldest."""
    for i, geo in enumerate(GEOS):
        if geo == "intersection":
            rows = "SELECT unnest(ix) AS id, ym, veh, harm FROM crash WHERE geom"
        else:
            rows = f"SELECT area[{i + 1}] AS id, ym, veh, harm FROM crash WHERE geom" + (" AND area[1] <> ''" if geo == "neighborhood" else "")
        con.execute(f"CREATE OR REPLACE TEMP TABLE r AS SELECT id, ym, CASE WHEN veh = 0 THEN 128 ELSE veh END AS seen, veh, harm FROM ({rows}) WHERE id <> ''")
        newest = [con.execute(f"SELECT max(ym) FROM r WHERE seen & {1 << b} > 0").fetchone()[0] for b in range(8)]
        # no crash in any of these areas (a new list of intersections): an empty file, not a stop
        first = min((n for n in newest if n is not None), default=con.execute("SELECT max(ym) FROM crash").fetchone()[0]) - 24
        ids = [r[0] for r in con.execute("SELECT DISTINCT id FROM r WHERE ym >= ? ORDER BY 1", [first]).fetchall()]
        at = {a: k for k, a in enumerate(ids)}
        # every month an area had a crash, hurt or not: a month with nobody hurt is a 0 on its small line
        seen = con.execute("SELECT id, ym, bit_or(seen) FROM r WHERE ym >= ? GROUP BY 1, 2 ORDER BY 1, 2", [first]).fetchall()
        hurt = con.execute(f"""SELECT id, ym, veh, {SUMS} FROM r WHERE ym >= ? AND list_sum(harm) > 0
            GROUP BY 1, 2, 3 ORDER BY 1, 2, 3""", [first]).fetchall()
        hc = list(zip(*hurt)) or [()] * 11
        dump(out / "rank" / f"{geo}.json", {
            "from": ym(first), "ids": ids,
            "seen": [[at[a] for a, _, _ in seen], [m - first for _, m, _ in seen], [b for *_, b in seen]],
            "area": deltas(at[a] for a in hc[0]), "month": [m - first for m in hc[1]], "veh": hc[2], "sums": hc[3:]})


def bucket(num: str) -> int:
    """Which address file a house number is in. site/src/lib/address.js has the JavaScript twin."""
    h = 0
    for c in num:
        h = (h * 31 + ord(c)) % 4294967296
    return h % BUCKETS


def write_addresses(data: pathlib.Path, out: pathlib.Path) -> None:
    """A search always has the whole house number, so the files are cut by it: one search, one file."""
    con = duckdb.connect()
    rows = con.execute(f"""SELECT num, skey, boro, substr(label, length(num) + 2), zip, CAST(round(lon * 1e6) AS INTEGER),
          CAST(round(lat * 1e6) AS INTEGER), borough, community_board, city_council, label = num || ' ' || substr(label, length(num) + 2)
        FROM read_parquet('{data}/addresses.parquet') ORDER BY num, skey, boro""")
    files = collections.defaultdict(list)
    while batch := rows.fetchmany(200_000):
        for r in batch:
            if not r[10]:
                sys.exit(f"an address label does not start with its number: {r}")
            files[bucket(r[0])].append(r)
    for b, rs in files.items():
        streets, places = Index(), Index()
        dump(out / "address" / f"{b:03x}.bin", packed(
            {"nums": [g[0] for g in groups([r[0] for r in rs])], "streets": streets, "places": places},
            n=runs([r[0] for r in rs]), street=[streets((r[1], r[3])) for r in rs],
            place=[places((r[2], r[4], r[7], r[8], r[9])) for r in rs], lon_=[r[5] for r in rs], lat_=[r[6] for r in rs]))


def build_id(data: pathlib.Path) -> str:
    """A checksum of everything the packs are made from, this code included: the same input, the same id."""
    h = hashlib.sha256()
    here = pathlib.Path(__file__).resolve().parent
    for f in [here / "build_packs.py", here / "packed.py", *sorted(f for f in data.rglob("*") if f.is_file())]:
        name = f.relative_to(data).as_posix() if data in f.parents else f.name
        if name.split("/")[0].startswith((".", "packs")):
            continue
        text = f.read_bytes()
        if name == "meta.json":  # less the id this script put there last time
            text = json.dumps({k: v for k, v in json.loads(text).items() if k != "build"}).encode()
        h.update(f"{name} {hashlib.sha256(text).hexdigest()}\n".encode())
    return h.hexdigest()[:12]


def main() -> None:
    data = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "site/static/data"
    # Built beside the old packs and put next to them whole. meta.json then names the new ones, and the old go last:
    # wherever a run is stopped, meta.json names packs that are whole. What a stopped run left goes first.
    for left in data.glob(".packs-*"):
        shutil.rmtree(left, ignore_errors=True)  # its workers may still be writing; then the next run gets the rest
    build = build_id(data)
    out, tmp = data / "packs", pathlib.Path(tempfile.mkdtemp(prefix=".packs-", dir=data))
    db = str(tmp / "rows.duckdb")
    con = duckdb.connect(db)
    sources = load_tables(con, data)
    new = tmp / "packs" / build
    areas, boards = area_index(con, sources)
    write_totals(con, new)
    write_rank(con, new)
    jobs = []
    for s in sources:
        t = "crash" if s in ("hurt", "none") else s
        for cut, col in (("m", "ym"), ("y", "ym // 12"), ("b", "board")):
            keys = [r[0] for r in con.execute(f"SELECT DISTINCT {col} FROM {t} ORDER BY 1").fetchall()]
            if t == "crash" and cut == "m":
                keys = range(keys[0], keys[-1] + 1)
            jobs += [(db, str(new), s, cut, k) for k in keys]
    con.close()
    size = collections.defaultdict(dict)
    with ProcessPoolExecutor(min(8, os.cpu_count() or 1)) as pool:
        for done in pool.map(write_pack, jobs, chunksize=4):
            for source, cut, key, n in done:
                size[source].setdefault(cut, {})[key] = n
    if (data / "addresses.parquet").exists():
        write_addresses(data, new)
    dump(new / "index.json", {"size": size, "boards": boards, "areas": areas})
    for f in [*data.glob("boundaries/*"), *data.glob("context/*"), *data.glob("ix_*.json"), *(data / s / "meta.json" for s in sources[2:])]:
        dump(new / f.relative_to(data), f.read_bytes())
    # every file of this build and its size: check_data.py goes by it before the data is kept or published
    dump(new / "files.json", {**{f.relative_to(data).as_posix(): f.stat().st_size for f in sorted(data.rglob("*"))
                                 if f.is_file() and f.name != "meta.json" and not f.relative_to(data).parts[0].startswith((".", "packs"))},
                              **{f"packs/{f.relative_to(tmp / 'packs').as_posix()}": f.stat().st_size for f in sorted(new.rglob("*")) if f.is_file()}})
    os.remove(db)
    out.mkdir(exist_ok=True)
    if (out / build).exists():  # the same data built again
        (out / build).rename(tmp / "old")
    new.rename(out / build)
    meta = data / "meta.json"
    dump(tmp / "meta.json", json.dumps({**(json.loads(meta.read_text()) if meta.exists() else {}), "build": build}, indent=2).encode())
    (tmp / "meta.json").replace(meta)
    for old in out.iterdir():
        if old.name != build:
            shutil.rmtree(old) if old.is_dir() else old.unlink()
    shutil.rmtree(tmp)
    print(f"  build {build}")
    for d in sorted((out / build).iterdir()):
        files = [f for f in d.rglob("*.*")] if d.is_dir() else [d]
        print(f"  {d.name}: {len(files)} files, {sum(f.stat().st_size for f in files) / 1e6:.1f} MB before gzip")


if __name__ == "__main__":
    main()
