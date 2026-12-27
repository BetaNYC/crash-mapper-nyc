# /// script
# requires-python = ">=3.11"
# dependencies = ["duckdb>=1.1"]
# ///
"""
Parity smoke test: ask the old SQL (tests/old/sql.js, the answer key) and the site's own counting
(src/lib/data/, on files made by pipeline/build_packs.py) about a small sample of real crashes, and
check both against the answers the live site gave for the same view.

Fixture: tests/fixtures/council22.parquet, every crash in City Council 22 from 2025-11 to 2026-10,
50 from the month before and after, and 400 from other districts (made 2026-11-19 from the
built per-year files). Expected numbers: the live map on 2026-11-19, Council 22, Nov 2025 to
Oct 2026, default filters: 572 crashes; injured 90 cyclist, 137 pedestrian, 392 motorist,
76 unknown (695); killed 0, 3, 2, 1 (6).

Run from site/: uv run tests/parity.py
"""
import json
import pathlib
import subprocess
import tempfile

import duckdb

SITE = pathlib.Path(__file__).resolve().parent.parent
FIX = SITE / "tests/fixtures/council22.parquet"

ALL_TYPES = {"injury": {"cyclist": True, "motorist": True, "pedestrian": True},
             "fatality": {"cyclist": True, "motorist": True, "pedestrian": True}, "noInjuryFatality": False}
ALL_VEHICLES = {k: True for k in ["car", "truck", "motorcycle", "bicycle", "suv", "busvan", "scooter", "other"]}
BASE = {"startDate": "2025-11", "endDate": "2026-10", "geo": "city_council", "identifier": "22",
        "filterType": ALL_TYPES, "filterVehicle": ALL_VEHICLES, "lngLats": []}


def sql(fn: str, params: dict) -> str:
    js = f"import * as S from './tests/old/sql.js'; process.stdout.write(S.{fn}({json.dumps(params)}))"
    return subprocess.run(["node", "--input-type=module", "-e", js], cwd=SITE, check=True,
                          capture_output=True, text=True).stdout


def counted(folder: str, params: dict) -> dict:
    """The site's own counting: totals, crashes on the map, and people hurt per month."""
    js = f"""import {{ readFileSync, readdirSync }} from 'node:fs';
      import {{ unpack }} from './src/lib/core/packed.js';
      import {{ mapAnswer }} from './src/lib/data/crashes.js';
      const at = '{folder}/packs/' + JSON.parse(readFileSync('{folder}/meta.json', 'utf8')).build + '/hurt/y/', packs = readdirSync(at).map((f) => unpack(new Uint8Array(readFileSync(at + f))));
      const {{ stats, rows }} = mapAnswer(packs, {json.dumps(params)});
      process.stdout.write(JSON.stringify({{ ...stats, dots: rows.reduce((n, r) => n + r.total_crashes, 0) }}))"""
    return json.loads(subprocess.run(["node", "--input-type=module", "-e", js], cwd=SITE, check=True, capture_output=True, text=True).stdout)


def main() -> None:
    con = duckdb.connect()
    con.execute(f"CREATE VIEW crashes_all_prod_v2 AS SELECT * FROM read_parquet('{FIX}')")
    row = con.execute(sql("statsSQL", BASE)).fetchone()
    cols = [d[0] for d in con.description]
    s = dict(zip(cols, row))
    want = {"total_crashes": 572, "cyclist_injured": 90, "pedestrian_injured": 137, "motorist_injured": 392,
            "other_injured": 76, "persons_injured": 695, "cyclist_killed": 0, "pedestrian_killed": 3,
            "motorist_killed": 2, "other_killed": 1, "persons_killed": 6}
    bad = {k: (s[k], v) for k, v in want.items() if s[k] != v}
    assert not bad, f"stats differ from the live site (got, want): {bad}"

    # The area filter leaves out the other districts; the date filter leaves out the months either side.
    citywide = con.execute(sql("statsSQL", {**BASE, "geo": "citywide", "identifier": ""})).fetchone()[0]
    ref = con.execute("""SELECT count(*) FROM crashes_all_prod_v2 WHERE year*100+month BETWEEN 202511 AND 202610
        AND (number_of_persons_injured > 0 OR number_of_persons_killed > 0)""").fetchone()[0]
    assert citywide == ref and citywide > 572, (citywide, ref)

    # Map dots: every counted crash with a location lands in some group.
    dots = con.execute(f"SELECT sum(total_crashes) FROM ({sql('mapSQL', BASE)})").fetchone()[0]
    located = con.execute(f"SELECT count(*) FROM crashes_all_prod_v2 WHERE has_geom AND CAST(city_council AS VARCHAR)='22' "
                          "AND year*100+month BETWEEN 202511 AND 202610 AND (number_of_persons_injured>0 OR number_of_persons_killed>0)").fetchone()[0]
    assert dots == located, (dots, located)

    # Trend: monthly rows add up to the same total.
    trend = con.execute(f"SELECT sum(total_crashes) FROM ({sql('trendSQL', BASE)})").fetchone()[0]
    assert trend == 572, trend

    # The site's own counting says the same.
    with tempfile.TemporaryDirectory() as folder:
        for script in ("tests/old/fixture.py", "../pipeline/build_packs.py"):
            subprocess.run(["uv", "run", "-q", script, folder], cwd=SITE, check=True)
        ours = counted(folder, BASE)
        assert {k: ours[k] for k in want} == want and ours["dots"] == dots, ours
        assert counted(folder, {**BASE, "geo": "citywide", "identifier": ""})["total_crashes"] == citywide

    print(f"parity ok: Council 22 = {s['total_crashes']} crashes, {s['persons_injured']} injured, "
          f"{s['persons_killed']} killed; citywide sample {citywide}; map dots {dots}; trend {trend}")


if __name__ == "__main__":
    main()
