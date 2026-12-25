"""Tests for the top 50 per community district and Joint Interest Area in
pipeline/pick_intersections.py (#83): on a small made-up city, every district and park gets at most
PER_BOARD places, the lists match a brute-force recount in plain Python (counts, twin merge, corners
on a line in both areas, a park's own list, the tie rule), and the coverage numbers (corners,
crashes, crashes in no circle) match too. Needs DuckDB.
Run: uv run --with duckdb python -m unittest pipeline/test_pick_intersections.py
(site/tests/pipeline.test.mjs runs it as part of `npm test`)."""
import csv
import json
import math
import random
import sys
import tempfile
import unittest
from pathlib import Path

import duckdb

sys.path.insert(0, str(Path(__file__).resolve().parent))
import pick_intersections as pk  # noqa: E402

X0, Y0 = 990_000.0, 190_000.0  # NY State Plane feet, lower Manhattan
SIDE = 3000.0
# district: (xmin, xmax); every district runs Y0 .. Y0 + SIDE. 164 is a Joint Interest Area.
CDS = {101: (X0, X0 + SIDE), 102: (X0 + SIDE, X0 + 2 * SIDE), 164: (X0 + 2 * SIDE, X0 + 2 * SIDE + 1000)}


def make_city(tmp: Path, seed: int = 7):
    rnd = random.Random(seed)
    corners = {}  # node_id: (x, y)
    nid = 1000
    for cd, (x1, _) in CDS.items():
        n = 2 if cd == 164 else 4
        for i in range(n):
            for j in range(4 if cd != 164 else 1):
                corners[nid] = (x1 + 150 + 300 * i, Y0 + 150 + 300 * j)
                nid += 1
    for j in range(3):  # on the line between 101 and 102
        corners[nid] = (X0 + SIDE, Y0 + 600 + 600 * j)
        nid += 1
    corners[nid] = (X0 + SIDE + 1650, Y0 + 2400)  # a twin pair in 102, 30 ft apart
    corners[nid + 1] = (X0 + SIDE + 1680, Y0 + 2400)
    corners[nid + 2] = (X0 + 2 * SIDE, Y0 + 150)  # on the edge of 102 and the Joint Interest Area

    crashes = []  # (x, y, date, injured, killed, ped_inj, ped_kill, cyc_inj, cyc_kill, mot_inj, mot_kill)
    for (x, y) in corners.values():
        on_line = x == X0 + SIDE  # busy, so they make both top lists
        for _ in range(rnd.randint(8, 10) if on_line else rnd.randint(0, 9)):
            a, r = rnd.uniform(0, 2 * math.pi), rnd.uniform(0, 40)
            pi, ci, mi, k = rnd.randint(0, 2), rnd.randint(0, 1), rnd.randint(0, 2), int(rnd.random() < 0.05)
            date = rnd.choice(["2025-03-10", "2026-01-05", "2026-06-30", "2023-01-01"])  # the last is outside
            crashes.append((x + r * math.cos(a), y + r * math.sin(a), date, pi + ci + mi, k, pi, k, ci, 0, mi, 0))
        crashes.append((x + 10, y, "2025-05-05", 0, 0, 0, 0, 0, 0, 0, 0))  # no one hurt: never counted
    # In the park, far from any corner (a park drive or highway): in its coverage, in no list.
    crashes.append((X0 + 2 * SIDE + 500, Y0 + 2500, "2025-08-08", 1, 0, 0, 0, 0, 0, 1, 0))

    con = duckdb.connect()
    con.execute("INSTALL spatial; LOAD spatial;")
    con.execute("CREATE TABLE c (node_id INTEGER, x DOUBLE, y DOUBLE)")
    con.executemany("INSERT INTO c VALUES (?, ?, ?)", [(k, *v) for k, v in corners.items()])
    to84 = "ST_Transform({}, 'EPSG:2263', 'EPSG:4326', always_xy := true)"
    con.execute(f"""COPY (SELECT node_id, 'CORNER ' || node_id AS name, 'Manhattan' AS borough, 'TEST' AS lion_release, x, y,
                       ST_X({to84.format('ST_Point(x, y)')}) AS lon, ST_Y({to84.format('ST_Point(x, y)')}) AS lat,
                       ST_AsWKB({to84.format('ST_Buffer(ST_Point(x, y), 90, 8)')}) AS circle FROM c)
                    TO '{tmp}/circles.parquet' (FORMAT parquet)""")
    con.execute("""CREATE TABLE k (x DOUBLE, y DOUBLE, d DATE, inj INTEGER, kil INTEGER, pi INTEGER, pk INTEGER,
                   ci INTEGER, ck INTEGER, mi INTEGER, mk INTEGER)""")
    con.executemany("INSERT INTO k VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", crashes)
    con.execute(f"""COPY (SELECT CAST(d AS TIMESTAMP) AS date_val, true AS has_geom,
                       ST_X({to84.format('ST_Point(x, y)')}) AS longitude, ST_Y({to84.format('ST_Point(x, y)')}) AS latitude,
                       inj AS number_of_persons_injured, kil AS number_of_persons_killed,
                       pi AS number_of_pedestrian_injured, pk AS number_of_pedestrian_killed,
                       ci AS number_of_cyclist_injured, ck AS number_of_cyclist_killed,
                       mi AS number_of_motorist_injured, mk AS number_of_motorist_killed FROM k)
                    TO '{tmp}/crashes.parquet' (FORMAT parquet)""")
    rows = []
    for i, (cd, (x1, x2)) in enumerate(CDS.items(), 1):
        wkt = f"POLYGON(({x1} {Y0}, {x2} {Y0}, {x2} {Y0 + SIDE}, {x1} {Y0 + SIDE}, {x1} {Y0}))"
        hexwkb = con.execute(f"SELECT ST_AsHEXWKB({to84.format(f'ST_GeomFromText({wkt!r})')})").fetchone()[0]
        rows.append((hexwkb, i, str(cd)))
    with open(tmp / "cd.csv", "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["the_geom", "cartodb_id", "identifier"])
        w.writerows(rows)
    for table, _ in pk.AREAS.values():  # step 6 (#123): the same lines under every other boundary type
        with open(tmp / f"{table}.csv", "w", newline="") as f:
            w = csv.writer(f)
            w.writerow(["the_geom", "cartodb_id", "identifier", "borough"])
            w.writerows([*r, r[2]] for r in rows)
    return corners, crashes


def brute_force(corners, crashes, per_board, start="2024-07-01", stop="2026-07-01"):
    """Each district's ranked list, worked out by hand: (node_id, crashes, hurt, ped_inj, killed)."""
    hurt = [c for c in crashes if start <= c[2] < stop and (c[3] > 0 or c[4] > 0)]
    near = lambda c, p: math.dist(c[:2], p) < 89  # noqa: E731
    # twins: corners under 50 ft apart; the kept one has most crashes in its own circle, then lower id
    ids = sorted(corners)
    group = {n: n for n in ids}
    for a in ids:
        for b in ids:
            if a < b and math.dist(corners[a], corners[b]) < pk.TWIN_FT:
                group[b] = group[a]
    places = {}
    for g in set(group.values()):
        members = [n for n in ids if group[n] == g]
        kept = min(members, key=lambda n: (-sum(near(c, corners[n]) for c in hurt), n))
        inside = [c for c in hurt if any(near(c, corners[m]) for m in members)]
        if inside:
            places[kept] = (len(inside), sum(c[3] + c[4] for c in inside), sum(c[5] for c in inside), sum(c[4] for c in inside))
    out = {}
    for cd, (x1, x2) in CDS.items():
        mine = [n for n in places if x1 - 1 <= corners[n][0] <= x2 + 1 and Y0 - 1 <= corners[n][1] <= Y0 + SIDE + 1]
        mine.sort(key=lambda n: (-places[n][0], -places[n][1], n))
        out[cd] = [(n, *places[n]) for n in mine[:per_board]]
    return out


class PerBoard(unittest.TestCase):
    def test_matches_brute_force(self):
        with tempfile.TemporaryDirectory() as t:
            tmp = Path(t)
            corners, crashes = make_city(tmp)
            saved = (pk.HOWMANY, pk.PER_BOARD, pk.PER_AREA, sys.argv)
            pk.HOWMANY, pk.PER_BOARD, pk.PER_AREA = 5, 6, 4
            sys.argv = ["pick_intersections.py", "--circles", str(tmp / "circles.parquet"), "--crashes", str(tmp / "crashes.parquet"),
                        "--cd-lines", str(tmp / "cd.csv"), "--area-lines", str(tmp), "--out", str(tmp / "ix.csv"), "--through", "2026-06"]
            try:
                pk.main()
            finally:
                pk.HOWMANY, pk.PER_BOARD, pk.PER_AREA, sys.argv = saved
            with open(tmp / "ix_cd.csv") as f:
                got = list(csv.DictReader(f))
            with open(tmp / "ix_areas.csv") as f:
                areas = list(csv.DictReader(f))
            with open(tmp / "ix_all.csv") as f:
                everything = list(csv.DictReader(f))
            cover = json.loads((tmp / "ix.json").read_text())["per_board"]["coverage"]
            want = brute_force(corners, crashes, per_board=6)

        by_cd = {}
        for r in got:
            by_cd.setdefault(int(r["community_district"]), []).append(r)
        self.assertEqual(set(by_cd), {101, 102, 164})  # the Joint Interest Area gets its own list (Noel, 2026-11-21)
        for cd, rows in by_cd.items():
            self.assertLessEqual(len(rows), 6)
            self.assertEqual([int(r["cd_rank"]) for r in rows], list(range(1, len(rows) + 1)))
            self.assertEqual([(int(r["node_id"]), int(r["crashcount"]), int(r["people_hurt"]), int(r["pedestrians_injured"]),
                               int(r["persons_killed"])) for r in rows], want[cd], f"district {cd}")
        # #124: the list of every place has each listed one, with the same counts, worst first.
        by_node = {r["node_id"]: r for r in everything}
        counts = ["crashcount", *(c for c, _ in pk.MODES)]
        for r in got:
            self.assertEqual([by_node[r["node_id"]][c] for c in counts], [r[c] for c in counts])
        self.assertEqual([int(r["crashcount"]) for r in everything], sorted((int(r["crashcount"]) for r in everything), reverse=True))
        # #123: with the same lines, every other boundary type's top 4 is the first 4 of the district's list.
        key = lambda r: (int(r["node_id"]), int(r["crashcount"]), int(r["people_hurt"]), int(r["pedestrians_injured"]), int(r["persons_killed"]))  # noqa: E731
        for geo in pk.AREAS:
            for cd in CDS:
                mine = [r for r in areas if (r["geo"], r["area"]) == (geo, str(cd))]
                self.assertEqual([int(r["area_rank"]) for r in mine], list(range(1, len(mine) + 1)))
                self.assertEqual([key(r) for r in mine], want[cd][:4], f"{geo} {cd}")
        # Coverage, by hand: corners on or inside each area; crashes that hurt someone in the window
        # inside it; and those in no circle (only the far one in the park).
        start, stop = "2024-07-01", "2026-07-01"
        hurt = [c for c in crashes if start <= c[2] < stop and (c[3] or c[4])]
        for cd, (x1, x2) in CDS.items():
            inside = lambda x, y, x1=x1, x2=x2: x1 <= x <= x2 and Y0 <= y <= Y0 + SIDE  # noqa: E731
            k = sum(x1 - 1 <= x <= x2 + 1 and Y0 - 1 <= y <= Y0 + SIDE + 1 for x, y in corners.values())
            n = [c for c in hurt if inside(c[0], c[1])]
            off = [c for c in n if all(math.dist(c[:2], p) >= 91 for p in corners.values())]
            self.assertEqual((cover[str(cd)]["corners"], cover[str(cd)]["crashes"], cover[str(cd)]["crashes_off_corner"]),
                             (k, len(n), len(off)), f"coverage {cd}")
        self.assertEqual(cover["164"]["crashes_off_corner"], 1)
        self.assertTrue(cover["164"]["jia"])
        # The corner on the edge of 102 and the park is in the park's list (the brute force above puts
        # it in both areas; the park has room for all its places).
        edge = max(corners)
        if any(n == edge for n, *_ in want[164]):
            self.assertIn("164", {r["community_district"] for r in got if r["node_id"] == str(edge)})
        self.assertIn(edge, [n for n, *_ in want[164]], "fixture: the edge corner should have a crash")
        # The fixture's busy corners on the 101/102 line make both lists, and say so in `boards`.
        in_both = {r["node_id"] for r in by_cd[101]} & {r["node_id"] for r in by_cd[102]}
        self.assertTrue(in_both, "a busy corner on the line between 101 and 102 should be in both lists")
        self.assertTrue(all(r["boards"] == "101 102" for r in got if r["node_id"] in in_both))


if __name__ == "__main__":
    unittest.main()
