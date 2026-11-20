# /// script
# requires-python = ">=3.11"
# dependencies = ["duckdb>=1.1"]
# ///
"""
Pick the 500 most dangerous intersections ourselves (#63), with the original method:
GreenInfo's ETL (GreenInfo-Network/nyc-crash-mapper-etl-script), main.py
update_intersections_crashcount() and highcrash_intersections/refresh_intersections_highestcrashes.py.

  1. For every intersection circle (pipeline/fetch_intersections.py, NYC Planning's LION), count
     the crashes inside it that injured or killed at least one person
     (number_of_persons_injured > 0 OR number_of_persons_killed > 0), as the original does.
     A crash inside two circles counts for both, as in the original (ST_CONTAINS per circle).
  2. The window is 24 months (INTERSECTIONS_CRASHCOUNT_MONTHS = 24). The original counted from
     "24 months before the newest crash" and kept counting nightly; we use the 24 full months
     ending with the last complete month of crash data, so the window has a clear start and end.
  3. Twin corners become one place, before ranking (Noel's decision on #63, 2026-11-20). LION
     sometimes has two or more corners a few feet apart for one real crossing (a divided street,
     a slip lane), and each would count the same crashes and take its own spot in the 500.
     Rule (ours; the original had nothing like it):
       - Corners less than TWIN_FT (50 ft) apart are one place. So are corners joined by a chain
         of such gaps (A-B 40 ft and B-C 40 ft: A, B and C are one place). LION 26D has 856
         such groups: 797 of 2 corners, the largest 7.
       - The place's shape is the union of its corners' 90-ft circles. Its crashes are the
         crashes inside that shape: a crash inside one, two or all of the circles counts once.
       - The place keeps one corner's ID, name, borough and point: the corner with the most
         crashes inside its own circle in the window; on a tie, the lower LION node ID. The
         other corners' IDs are listed in merged_node_ids.
     Places farther apart than TWIN_FT are not merged: a crash inside both of their circles
     still counts for both, as in the original.
  4. Keep the 500 with the highest count (HOWMANY_INTERSECTIONS = 500). The original had no tie
     rule (ORDER BY crashcount DESC LIMIT 500). Ours: on a tied count, more people injured or
     killed in the window ranks higher; then the lower LION node ID.

Inputs
  data/crashes_all_prod_v2.parquet                 pipeline/build.py, or with --crashes the site's
                                                   own yearly files (data/crashes/<year>.parquet), which
                                                   carry the same fields; the rebuild (#64) reads those
                                                   from the published site instead of asking the City
  data/cache/lion/intersections_<release>.parquet  pipeline/fetch_intersections.py

Output, in the shape build.py reads (the_geom as hex WKB in WGS 84, cartodb_id, name, borough,
crashcount), plus where each one came from:
  data/reference/boundaries_wkb/nyc_highcrash_intersections.csv
      cartodb_id is the LION node ID (of the kept corner, for a merged place), so an intersection
      keeps its key ("BOROUGH, NAME|id") from one rebuild to the next. the_geom is the circle, or
      for a merged place the union of its circles. Extra columns: node_id, rank, people_hurt,
      merged_node_ids (the other corners merged in, space-separated; empty for most),
      window_start, window_end, lion_release, built.
  data/reference/boundaries_wkb/nyc_highcrash_intersections.json   the method, window and sources

Usage
  uv run pipeline/pick_intersections.py [--release 26d] [--through YYYY-MM] [--out CSV]
      [--compare [OLD.csv]] [--report REPORT.md]
    --compare  compare with another list of 500 (default: CHEKPEDS's, data/reference/chekpeds/)
"""
import argparse
import datetime as dt
import json
import pathlib

import duckdb

ROOT = pathlib.Path(__file__).resolve().parent.parent
CRASHES = ROOT / "data/crashes_all_prod_v2.parquet"
CACHE = ROOT / "data/cache/lion"
OUT = ROOT / "data/reference/boundaries_wkb/nyc_highcrash_intersections.csv"
HOWMANY = 500
MONTHS = 24
TWIN_FT = 50  # corners closer than this are one place (step 3)
MATCH_FT = 90  # an old circle "is" a new one when its center is within one radius of it
CHEKPEDS_500 = ROOT / "data/reference/chekpeds/nyc_highcrash_intersections.csv"  # copied from CARTO, kept for comparison


def month_add(d: dt.date, n: int) -> dt.date:
    m = d.year * 12 + d.month - 1 + n
    return dt.date(m // 12, m % 12 + 1, 1)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--release", default="26d", help="LION release of the circles, e.g. 26d")
    ap.add_argument("--through", help="last month of the window, YYYY-MM (default: last complete month of data)")
    ap.add_argument("--crashes", default=str(CRASHES),
                    help="crash Parquet file(s), a path or glob: build.py's table or the site's yearly files")
    ap.add_argument("--out", type=pathlib.Path, default=OUT)
    ap.add_argument("--compare", type=pathlib.Path, nargs="?", const=CHEKPEDS_500,
                    help="another list of 500 to compare with (default: CHEKPEDS's)")
    ap.add_argument("--report", type=pathlib.Path, help="write the comparison here (markdown)")
    args = ap.parse_args()
    circles = CACHE / f"intersections_{args.release.lower()}.parquet"
    if not circles.exists():
        raise SystemExit(f"{circles} missing; run pipeline/fetch_intersections.py --release {args.release}")

    con = duckdb.connect()
    con.execute("INSTALL spatial; LOAD spatial;")
    src = f"read_parquet('{args.crashes}')"
    cols = {r[0] for r in con.execute(f"DESCRIBE SELECT * FROM {src}").fetchall()}
    # build.py's table has the_geom; the site's files say has_geom (the_geom IS NOT NULL there).
    mapped = "has_geom" if "has_geom" in cols else "the_geom IS NOT NULL"
    newest = con.execute(f"SELECT max(date_val) FROM {src}").fetchone()[0].date()
    if args.through:
        y, m = map(int, args.through.split("-"))
        end_month = dt.date(y, m, 1)
    else:
        # The newest crash's month is still filling in; the month before it is complete.
        end_month = month_add(newest.replace(day=1), -1)
    start = month_add(end_month, -(MONTHS - 1))
    stop = month_add(end_month, 1)  # first day after the window
    window = (start.isoformat(), (stop - dt.timedelta(days=1)).isoformat())
    built = dt.date.today().isoformat()
    print(f"window {window[0]} .. {window[1]} (newest crash {newest})")

    # Crashes as plain WKB-built points (no CRS tag), so they compare with the circles in any
    # DuckDB version. Same test as build.py's join: the crash point inside the circle polygon.
    con.execute(f"""
      CREATE TABLE crash AS
      SELECT ST_Point(longitude, latitude) AS g,
             coalesce(number_of_persons_injured, 0) + coalesce(number_of_persons_killed, 0) AS hurt
      FROM {src}
      WHERE {mapped} AND date_val >= DATE '{start}' AND date_val < DATE '{stop}'
        AND (number_of_persons_injured > 0 OR number_of_persons_killed > 0)""")
    con.execute(f"""
      CREATE TABLE circle AS
      SELECT node_id, name, borough, lion_release, x, y, ST_GeomFromWKB(circle) AS geom
      FROM '{circles}'""")
    merge_twins(con)
    # Each crash once per place (the union of its circles), so a crash in two twin circles is one.
    con.execute("""
      CREATE TABLE counted AS
      SELECT p.place_id AS node_id, count(*) AS crashcount, sum(cr.hurt) AS people_hurt
      FROM place p JOIN crash cr ON ST_Within(cr.g, p.geom)
      GROUP BY p.place_id""")
    con.execute(f"""
      CREATE TABLE ranked AS
      SELECT ci.node_id, ci.name, ci.borough, ci.lion_release, ci.x, ci.y, p.geom, p.merged_node_ids,
             k.crashcount, k.people_hurt,
             row_number() OVER (ORDER BY k.crashcount DESC, k.people_hurt DESC, ci.node_id) AS rank
      FROM place p JOIN circle ci ON ci.node_id = p.place_id JOIN counted k ON k.node_id = p.place_id""")
    cut = con.execute(f"SELECT crashcount FROM ranked WHERE rank = {HOWMANY}").fetchone()[0]
    twins = con.execute(f"""
      SELECT count(*), coalesce(sum(n), 0), count(*) FILTER (WHERE n = 2),
             (SELECT count(*) FROM ranked WHERE rank <= {HOWMANY} AND merged_node_ids <> '')
      FROM (SELECT place_id, count(*) n FROM member GROUP BY 1 HAVING n > 1)""").fetchone()
    twins = {"groups": twins[0], "corners": twins[1], "pairs": twins[2], "in_top": twins[3]}
    print(f"twin corners: {twins['corners']} corners merged into {twins['groups']} places "
          f"({twins['pairs']} pairs); {twins['in_top']} merged places in the top {HOWMANY}")
    tied_in, tied_all = con.execute(
        f"SELECT count(*) FILTER (WHERE rank <= {HOWMANY}), count(*) FROM ranked WHERE crashcount = {cut}").fetchone()
    con.execute(f"""
      COPY (
        SELECT ST_AsHEXWKB(geom) AS the_geom, node_id AS cartodb_id, name, borough, crashcount,
               node_id, rank, people_hurt, merged_node_ids, '{window[0]}' AS window_start, '{window[1]}' AS window_end,
               lion_release, '{built}' AS built
        FROM ranked WHERE rank <= {HOWMANY} ORDER BY rank
      ) TO '{args.out}' (HEADER, DELIMITER ',')""")
    top, bottom = con.execute(f"SELECT max(crashcount), min(crashcount) FROM ranked WHERE rank <= {HOWMANY}").fetchone()
    release = con.execute("SELECT any_value(lion_release) FROM circle").fetchone()[0]
    meta = {
        "what": f"The {HOWMANY} intersections with the most crashes that injured or killed someone, "
                f"{window[0]} to {window[1]}",
        "method": "GreenInfo's ETL (update_intersections_crashcount, refresh_intersections_highestcrashes.py): "
                  "crashes with number_of_persons_injured > 0 or number_of_persons_killed > 0 inside each "
                  "90-foot circle; a crash inside two circles counts for both; top 500 by count",
        "twin_corners": f"corners less than {TWIN_FT} ft apart (or chained by such gaps) are one place, "
                        "merged before ranking: its shape is the union of their circles, a crash inside "
                        "any of them counts once, and it keeps the ID, name and point of the corner with "
                        "the most crashes in its own circle (tie: lower LION node ID)",
        "twins_merged": twins,
        "tie_rule": "more people injured or killed in the window first, then the lower LION node ID",
        "window_start": window[0], "window_end": window[1], "months": MONTHS,
        "crash_data_through": newest.isoformat(),
        "crashcount_range": [bottom, top],
        "tied_at_cutoff": {"crashcount": cut, "kept": tied_in, "of": tied_all},
        "circles": f"{con.execute('SELECT count(*) FROM circle').fetchone()[0]:,} intersections from LION {release}",
        "places": con.execute("SELECT count(*) FROM place").fetchone()[0],
        "lion_release": release,
        "built": built,
        "rebuild": "every two years (#64)",
        "sources": [
            {"name": "Motor Vehicle Collisions - Crashes (h9gi-nx95)", "publisher": "NYPD, on NYC Open Data",
             "url": "https://data.cityofnewyork.us/d/h9gi-nx95"},
            {"name": f"LION single-line street base map, release {release}",
             "publisher": "NYC Department of City Planning",
             "url": "https://www.nyc.gov/content/planning/pages/resources/datasets/lion"},
        ],
        "modified": "Modified by BetaNYC: built from the sources above; not an official City list.",
    }
    args.out.with_suffix(".json").write_text(json.dumps(meta, indent=1) + "\n")
    print(f"wrote {args.out}: {HOWMANY} intersections, {top} down to {bottom} crashes; "
          f"{tied_in} of {tied_all} tied at {cut} kept")

    if args.compare:
        report = compare(con, args.compare, meta)
        if args.report:
            args.report.write_text(report)
            print(f"wrote {args.report}")
        else:
            print(report)


def merge_twins(con: duckdb.DuckDBPyConnection) -> None:
    """Twin corners (step 3): tables member(node_id, place_id) and place(place_id, geom, merged_node_ids)."""
    pairs = con.execute(f"""
      SELECT a.node_id, b.node_id FROM circle a JOIN circle b
        ON b.node_id > a.node_id AND b.x BETWEEN a.x - {TWIN_FT} AND a.x + {TWIN_FT}
       AND b.y BETWEEN a.y - {TWIN_FT} AND a.y + {TWIN_FT}
      WHERE sqrt((a.x - b.x) ^ 2 + (a.y - b.y) ^ 2) < {TWIN_FT}""").fetchall()
    root: dict[int, int] = {}  # union-find: corners chained by gaps under TWIN_FT share a root

    def find(n: int) -> int:
        while root.setdefault(n, n) != n:
            root[n] = root.setdefault(root[n], root[n])
            n = root[n]
        return n

    for a, b in pairs:
        ra, rb = find(a), find(b)
        if ra != rb:
            root[max(ra, rb)] = min(ra, rb)
    con.execute("CREATE TABLE grp (node_id INTEGER, grp INTEGER)")
    if root:
        con.executemany("INSERT INTO grp VALUES (?, ?)", [(n, find(n)) for n in list(root)])
    # The kept corner: most crashes inside its own circle, then the lower node ID.
    con.execute("""
      CREATE TABLE member AS
      WITH grouped AS (
        SELECT ci.node_id, coalesce(t.grp, ci.node_id) AS grp, t.grp IS NOT NULL AS twin
        FROM circle ci LEFT JOIN grp t USING (node_id)),
      own AS (  -- crashes inside each twin corner's own circle
        SELECT gr.node_id, gr.grp, count(cr.hurt) AS n
        FROM grouped gr JOIN circle ci USING (node_id) LEFT JOIN crash cr ON ST_Within(cr.g, ci.geom)
        WHERE gr.twin GROUP BY ALL),
      kept AS (SELECT grp, arg_min(node_id, (-n, node_id)) AS place_id FROM own GROUP BY grp)
      SELECT gr.node_id, coalesce(k.place_id, gr.node_id) AS place_id
      FROM grouped gr LEFT JOIN kept k USING (grp)""")
    con.execute("""
      CREATE TABLE place AS
      SELECT mb.place_id, CASE WHEN count(*) = 1 THEN any_value(ci.geom) ELSE ST_Union_Agg(ci.geom) END AS geom,
             coalesce(string_agg(CAST(mb.node_id AS VARCHAR), ' ' ORDER BY mb.node_id)
                      FILTER (WHERE mb.node_id <> mb.place_id), '') AS merged_node_ids
      FROM member mb JOIN circle ci USING (node_id) GROUP BY mb.place_id""")


def compare(con: duckdb.DuckDBPyConnection, old_csv: pathlib.Path, meta: dict) -> str:
    """Overlap between another list of 500 and ours, and the biggest differences."""
    con.execute(f"""
      CREATE TABLE old AS
      SELECT name AS old_name, borough AS old_borough, CAST(crashcount AS INTEGER) AS old_count,
             ST_GeomFromHEXEWKB(the_geom) AS geom,
             ST_Transform(ST_Centroid(ST_GeomFromHEXEWKB(the_geom)), 'EPSG:4326', 'EPSG:2263', always_xy := true) AS c
      FROM read_csv('{old_csv}', all_varchar = true)""")
    # each old circle: the nearest LION corner, and our count for the old circle itself, same window
    con.execute(f"""
      CREATE TABLE old_m AS
      SELECT o.old_name, o.old_borough, o.old_count, n.place_id AS node_id, n.ft,
             (SELECT count(*) FROM crash cr WHERE ST_Within(cr.g, o.geom)) AS count_now
      FROM old o LEFT JOIN LATERAL (
        SELECT mb.place_id, ST_Distance(o.c, ST_Point(ci.x, ci.y)) AS ft
        FROM circle ci JOIN member mb USING (node_id)
        WHERE ci.x BETWEEN ST_X(o.c) - {MATCH_FT} AND ST_X(o.c) + {MATCH_FT}
          AND ci.y BETWEEN ST_Y(o.c) - {MATCH_FT} AND ST_Y(o.c) + {MATCH_FT}
        ORDER BY ft LIMIT 1) n ON n.ft <= {MATCH_FT}""")
    con.execute(f"""
      CREATE TABLE both_m AS
      SELECT m.*, r.rank, r.name AS new_name FROM old_m m
      LEFT JOIN ranked r ON r.node_id = m.node_id AND r.rank <= {HOWMANY}""")
    n_old, kept = con.execute("SELECT count(*), count(rank) FROM both_m").fetchone()
    kept_nodes = con.execute("SELECT count(DISTINCT node_id) FROM both_m WHERE rank IS NOT NULL").fetchone()[0]
    dropped = con.execute(f"""
      SELECT m.old_name, m.old_borough, m.old_count, m.count_now, coalesce(r.rank::VARCHAR, '-')
      FROM both_m m LEFT JOIN ranked r ON r.node_id = m.node_id
      WHERE m.rank IS NULL ORDER BY m.old_count DESC, m.count_now DESC LIMIT 15""").fetchall()
    added = con.execute(f"""
      SELECT r.rank, r.name, r.borough, r.crashcount FROM ranked r
      WHERE r.rank <= {HOWMANY} AND r.node_id NOT IN (SELECT node_id FROM both_m WHERE node_id IS NOT NULL)
      ORDER BY r.rank LIMIT 15""").fetchall()
    n_added = con.execute(f"""SELECT count(*) FROM ranked r WHERE r.rank <= {HOWMANY}
      AND r.node_id NOT IN (SELECT node_id FROM both_m WHERE node_id IS NOT NULL)""").fetchone()[0]
    top10 = con.execute("SELECT rank, name, borough, crashcount FROM ranked WHERE rank <= 10 ORDER BY rank").fetchall()
    old10 = con.execute("SELECT old_name, old_borough, old_count, count_now FROM both_m ORDER BY old_count DESC LIMIT 10").fetchall()
    by_boro = con.execute(f"""
      SELECT b, coalesce(o, 0), coalesce(n, 0) FROM
        (SELECT old_borough b, count(*) o FROM old_m GROUP BY 1) FULL JOIN
        (SELECT borough b, count(*) n FROM ranked WHERE rank <= {HOWMANY} GROUP BY 1) USING (b) ORDER BY 1""").fetchall()

    old_lo, old_hi = con.execute("SELECT min(old_count), max(old_count) FROM old").fetchone()
    prev = con.execute(f"""SELECT any_value(window_start), any_value(window_end), any_value(lion_release), any_value(built)
      FROM read_csv('{old_csv}', all_varchar = true)""").fetchone() if "window_start" in [
        r[0] for r in con.execute(f"DESCRIBE SELECT * FROM read_csv('{old_csv}', all_varchar = true)").fetchall()] else None
    if prev:  # our own previous list (#64)
        them, short, title = "the previous list's", "previous", "new vs previous"
        about = (f"- Previous: built {prev[3]}, crashes {prev[0]} to {prev[1]}, LION {prev[2]}. Counts {old_hi} down to {old_lo}. "
                 '"Now" below is the new count for the old circle in the new window.')
    else:
        them, short, title = "CHEKPEDS's", "CHEKPEDS", "ours vs CHEKPEDS's"
        about = (f"- CHEKPEDS's: `nyc_highcrash_intersections` as copied from CARTO. Their counts run {old_hi} down to {old_lo}, "
                 'from whenever GreenInfo last refreshed the list (the date is not recorded). "Now" below is our count for '
                 "their own circle in our window.")
    t = lambda rows: "\n".join("| " + " | ".join(str(x) for x in r) + " |" for r in rows)  # noqa: E731
    w = f"{meta['window_start']} to {meta['window_end']}"
    return f"""# Top 500 intersections: {title}

**Report generated:** {meta['built']}
**Data current as of:** crashes through {meta['crash_data_through']} (NYC Open Data h9gi-nx95); LION {meta['lion_release']}

Made by `pipeline/pick_intersections.py --compare`.


- New: crashes that injured or killed someone, {w}, in 90-ft circles around {meta['circles']}. Counts {meta['crashcount_range'][1]} down to {meta['crashcount_range'][0]}. Tie at the cutoff: {meta['tied_at_cutoff']['kept']} of {meta['tied_at_cutoff']['of']} intersections with {meta['tied_at_cutoff']['crashcount']} crashes kept ({meta['tie_rule']}).
- Twin corners: {meta['twins_merged']['corners']} corners less than {TWIN_FT} ft apart were merged into {meta['twins_merged']['groups']} places before ranking ({meta['twins_merged']['pairs']} of them pairs), so one crossing takes one spot. {meta['twins_merged']['in_top']} of the 500 are merged places; a crash inside two of a place's circles counts once.
{about}

**Overlap: {kept} of {n_old} of {them} circles are in the new 500** (center within {MATCH_FT} ft of one of the new 500 corners; {kept_nodes} distinct places). {n_added} of the new 500 are new.

By borough:

| borough | {short} | new |
|---|---|---|
{t(by_boro)}

### Top 10, new

| rank | intersection | borough | crashes |
|---|---|---|---|
{t(top10)}

### Top 10, {short}

| intersection | borough | count then | now |
|---|---|---|---|
{t(old10)}

### Biggest drops: {them} highest-count circles not in the new 500

| intersection | borough | count then | now | new rank |
|---|---|---|---|---|
{t(dropped)}

### Biggest additions: the new list's highest-ranked that were not in {short}

| rank | intersection | borough | crashes |
|---|---|---|---|
{t(added)}
"""


if __name__ == "__main__":
    main()
