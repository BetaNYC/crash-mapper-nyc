# /// script
# requires-python = ">=3.11"
# dependencies = ["duckdb>=1.1"]
# ///
"""A small data folder for the tests, from the fixture crashes: crashes, their chart sums and a few
made-up complaints, summonses and addresses, in the shapes build.py and its sisters write.
Usage: uv run tests/old/fixture.py FOLDER, then uv run ../pipeline/build_packs.py FOLDER"""
import json
import pathlib
import sys

import duckdb

HERE = pathlib.Path(__file__).resolve().parent
VEH = ["car", "truck", "motorcycle", "bicycle", "suv", "busvan", "scooter", "other"]


def main() -> None:
    out = pathlib.Path(sys.argv[1])
    for d in ("crashes", "parking", "summons"):
        (out / d).mkdir(parents=True, exist_ok=True)
    con = duckdb.connect()
    con.execute(f"""CREATE TABLE c AS SELECT *, CASE WHEN intersection IS NOT NULL THEN [intersection] END AS intersections
        FROM read_parquet('{HERE.parent / 'fixtures/council22.parquet'}')""")
    for (y,) in con.execute("SELECT DISTINCT year FROM c").fetchall():
        con.execute(f"COPY (SELECT * FROM c WHERE year = {y} ORDER BY month, cartodb_id) TO '{out}/crashes/{y}.parquet'")
    # build.py's blame rules, for the charts' answer key
    motor = "(hasvehicle_motorcycle::INT + hasvehicle_busvan::INT + hasvehicle_car::INT + hasvehicle_suv::INT + hasvehicle_truck::INT + hasvehicle_other::INT)"
    bikes = "(hasvehicle_bicycle::INT + hasvehicle_scooter::INT)"
    con.execute(f"""CREATE TABLE b AS SELECT *, {motor} = 0 AND {bikes} > 0 AS bike,
        CASE WHEN {motor} = 0 AND {bikes} > 0 THEN 1 / {bikes} ELSE 1 / greatest(1, {motor}) END AS part FROM c""")
    who = {"bike": "bike AND hasvehicle_bicycle", "scooter": "bike AND hasvehicle_scooter", "other": f"hasvehicle_other OR {motor} + {bikes} = 0",
           **{v: f"hasvehicle_{v}" for v in ("motorcycle", "busvan", "car", "suv", "truck")}}
    people = {"persons": "(number_of_pedestrian_{h} + number_of_cyclist_{h} + number_of_motorist_{h})", **{p: f"number_of_{p}_{{h}}" for p in ("pedestrian", "cyclist", "motorist")}}
    blame = [f"CASE WHEN {w} THEN part * {q.format(h=h)} ELSE 0 END AS {p}_{h}_by{v}" for v, w in who.items() for p, q in people.items() for h in ("injured", "killed")]
    names = [b.split(" AS ")[-1] for b in blame]
    con.execute(f"COPY (SELECT cartodb_id, {', '.join(blame)} FROM b) TO '{out}/blame.parquet'")
    con.execute(f"CREATE TABLE f AS SELECT * EXCLUDE (bike, part), {', '.join(blame)} FROM b")
    counts = [f"number_of_{p}_{h}" for p in people for h in ("injured", "killed")]
    sums = "COUNT(*) AS crashes, " + ", ".join(f"SUM({c})::DOUBLE AS {c}" for c in counts + names)
    flags = ", ".join(f"hasvehicle_{v}" for v in VEH)
    con.execute(f"""COPY (SELECT year, month, borough, city_council, community_board, neighborhood, nypd_precinct, senate, assembly, has_geom,
        {flags}, {sums} FROM f GROUP BY ALL) TO '{out}/chart.parquet'""")
    con.execute(f"COPY (SELECT year, month, intersection, TRUE AS has_geom, {flags}, {sums} FROM f WHERE intersection IS NOT NULL GROUP BY ALL) TO '{out}/chart_ix.parquet'")
    # complaints and summonses at the crashes' own places
    area = "coalesce(borough, '') AS borough, city_council, community_board, neighborhood, nypd_precinct, senate, assembly, intersection, year, month"
    at = "round(latitude * 1e5)::INT AS lat5, round(longitude * 1e5)::INT AS lon5"
    con.execute(f"""COPY (SELECT DISTINCT ON (lat5, lon5, descriptor, year, month) {at}, ['Blocked Hydrant', 'Blocked Sidewalk', 'Double Parked'][1 + cartodb_id % 3] AS descriptor,
        (1 + cartodb_id % 4)::INT AS n, on_street_name AS addr, {area} FROM c WHERE has_geom ORDER BY ALL) TO '{out}/parking/all.parquet'""")
    con.execute(f"""COPY (SELECT DISTINCT ON (lat5, lon5, veh_category, chg_law_cd, violation_code, year, month) {at}, ['CAR/SUV', 'BIKE', 'MCL'][1 + cartodb_id % 3] AS veh_category,
        ['NYC', 'NYCTRR', 'VTL', NULL][1 + cartodb_id % 4] AS chg_law_cd, ['1110A', '403A5', NULL][1 + cartodb_id % 3] AS violation_code,
        (1 + cartodb_id % 5)::INT AS n, {area} FROM c WHERE has_geom ORDER BY ALL) TO '{out}/summons/all.parquet'""")
    for d, word in (("parking", "complaints"), ("summons", "summonses")):
        months = con.execute(f"SELECT year, month, sum(n)::INT FROM read_parquet('{out}/{d}/all.parquet') GROUP BY 1, 2 ORDER BY 1, 2").fetchall()
        (out / d / "meta.json").write_text(json.dumps({"months": [{"month": f"{y}-{m:02d}", word: n} for y, m, n in months]}))
    con.execute(f"""COPY (SELECT * FROM (VALUES
        ('BROADWAY', '250', '1', '250 BROADWAY', '10007', -74.007, 40.713, 'Manhattan', 101, 1),
        ('BROADWAY', '250', '3', '250 BROADWAY', '11211', -73.96, 40.7, 'Brooklyn', 301, 34),
        ('1 AVE', '250', '1', '250 1 AVENUE', '10009', -73.98, 40.731, 'Manhattan', 106, 4),
        ('35 AVE', '37-12', '4', '37-12 35 AVENUE', '11101', -73.92, 40.755, 'Queens', 401, 26)
        ) t(skey, num, boro, label, zip, lon, lat, borough, community_board, city_council) ORDER BY skey) TO '{out}/addresses.parquet'""")
    lo, hi = con.execute("SELECT min(year * 100 + month), max(year * 100 + month) FROM c").fetchone()
    (out / "meta.json").write_text(json.dumps({"min_month": f"{lo // 100}-{lo % 100:02d}", "max_month": f"{hi // 100}-{hi % 100:02d}"}))


if __name__ == "__main__":
    main()
