# /// script
# requires-python = ">=3.11"
# dependencies = ["duckdb>=1.1"]
# ///
"""
The answer key: runs the site's old SQL (tests/old/*.js) in DuckDB on the built Parquet files.
tests/same_numbers.mjs writes the questions and compares. Two uses:
  answers.py --build DATA DB     load the Parquet files once
  answers.py DB QUESTIONS        read a JSON list of questions, print a JSON list of answers
"""
import hashlib
import json
import pathlib
import re
import sys

import duckdb


def build(data: str, db: str) -> None:
    pathlib.Path(db).unlink(missing_ok=True)
    con = duckdb.connect(db)
    con.execute(f"CREATE TABLE crashes_all_prod_v2 AS SELECT * FROM read_parquet('{data}/crashes/*.parquet')")
    for t, f in [("chart", "chart"), ("chart_ix", "chart_ix"), ("blame", "blame"), ("parking", "parking/*"), ("summons", "summons/*"), ("addresses", "addresses")]:
        if list(pathlib.Path(data).glob(f"{f}.parquet")):
            con.execute(f"CREATE TABLE {t} AS SELECT * FROM read_parquet('{data}/{f}.parquet')")
    # The layers never worked with an intersection picked: their files name the column in the singular,
    # and the old SQL asked for the list. The key here gets the list, so the two can be compared.
    for t in ("parking", "summons"):
        if con.execute("SELECT count(*) FROM duckdb_tables() WHERE table_name = ?", [t]).fetchone()[0]:
            con.execute(f"ALTER TABLE {t} ADD COLUMN intersections VARCHAR[]")
            con.execute(f"UPDATE {t} SET intersections = [intersection] WHERE intersection IS NOT NULL")


def inside(x: float, y: float, ring: list) -> bool:
    hit, j = False, len(ring) - 1
    for i in range(len(ring)):
        (xi, yi), (xj, yj) = ring[i], ring[j]
        if (yi > y) != (yj > y) and x < ((xj - xi) * (y - yi)) / (yj - yi) + xi:
            hit = not hit
        j = i
    return hit


def box(ring: list, x: str, y: str, k: float = 1) -> str:
    xs, ys = [p[0] * k for p in ring], [p[1] * k for p in ring]
    return f"{x} BETWEEN {min(xs)!r}::DOUBLE AND {max(xs)!r}::DOUBLE AND {y} BETWEEN {min(ys)!r}::DOUBLE AND {max(ys)!r}::DOUBLE"


def ids_inside(con, rings: list) -> None:
    con.execute("CREATE OR REPLACE TEMP TABLE custom_ids (cartodb_id INTEGER, area INTEGER)")
    for i, ring in enumerate(rings):
        rows = con.execute(f"SELECT cartodb_id, longitude, latitude FROM crashes_all_prod_v2 WHERE has_geom AND {box(ring, 'longitude', 'latitude')}").fetchall()
        ids = [r[0] for r in rows if inside(r[1], r[2], ring)]
        con.execute("INSERT INTO custom_ids SELECT unnest(?::INTEGER[]), ?", [ids, i])


def keys_inside(con, table: str, rings: list) -> None:
    ks = set()
    for ring in rings:
        for lon, lat in con.execute(f"SELECT DISTINCT lon5, lat5 FROM {table} WHERE {box(ring, 'lon5', 'lat5', 1e5)}").fetchall():
            if inside(lon / 1e5, lat / 1e5, ring):
                ks.add(lon * 100000000 + lat)
    con.execute(f"CREATE OR REPLACE TEMP TABLE {table}_custom AS SELECT unnest(?::BIGINT[]) AS k", [list(ks)])


def text(v) -> str:
    if v is None:
        return ""
    if isinstance(v, float):
        return str(int(v)) if v == int(v) else repr(v)
    return str(v)


def answer(con, q: dict) -> dict:
    if q.get("rings"):
        if q["what"] in ("parking", "summons"):
            keys_inside(con, q["what"], q["rings"])
        else:
            ids_inside(con, q["rings"])
    if q.get("view"):
        con.execute(re.sub(r"^CREATE OR REPLACE VIEW", "CREATE OR REPLACE TEMP VIEW", q["view"]))
    out = {}
    for name, sql in q["sql"].items():
        cur = con.execute(sql)
        cols = [d[0] for d in cur.description]
        rows = cur.fetchall()
        if name.startswith("#"):  # many rows: how many, and a checksum of them in any order
            lines = sorted("|".join(text(v) for v in r) for r in rows)
            out[name] = [len(lines), hashlib.md5("\n".join(lines).encode()).hexdigest()]
            if q.get("show"):
                out[name].append(lines[:2000])
        else:
            out[name] = [dict(zip(cols, [float(v) if not isinstance(v, (str, type(None))) else v for v in r])) for r in rows]
    return out


def main() -> None:
    if sys.argv[1] == "--build":
        return build(sys.argv[2], sys.argv[3])
    con = duckdb.connect(sys.argv[1], read_only=True)
    con.execute("SET threads = 2")
    print(json.dumps([answer(con, q) for q in json.loads(pathlib.Path(sys.argv[2]).read_text())]))


if __name__ == "__main__":
    main()
