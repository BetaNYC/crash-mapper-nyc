---
title: Crash Mapper open source prototype
created: 2026-11-18
type: readme
status: prototype
tags: [crash-mapper, chekpeds, prototype]
---

# Crash Mapper: open source prototype

A working prototype of NYC Crash Mapper (crashmapper.org, run by CHEKPEDS) with no CARTO and
no paid services. Every crash the City has published, 2012-07-01 to the latest City data (#33).

**Report generated:** 2026-11-18
**Data current as of:** 2026-11-18 (NYC Open Data pull; latest crash 2026-11-15)

## What it proves

1. **Same data model.** `data/crashes_all_prod_v2.parquet` has the same 117 columns, names and
   order as CHEKPEDS's CARTO table `crashes_all_prod_v2`, rebuilt from NYC Open Data by porting
   the nightly job (`GreenInfo-Network/nyc-crash-mapper-etl-script`, `main.py`).
2. **Same answers.** The app runs the original app's SQL (`sql_queries.js`), ported to DuckDB,
   in the browser. Community Board 306 with "pedestrian injury," Dec 2025 to Nov 2026, returns
   73 crashes, 74 pedestrians injured, 80 people injured: the same as the live site's query.
   (Checked with CHEKPEDS's district lines. Since #82 the districts are NYC Planning's 26c lines,
   so district numbers can differ from the live site's; see Known gaps.)
3. **No server.** Each filter change is a local query, about 0.1 to 0.3 seconds.

## How it matches (checked row by row against the live CARTO table)

See `data/validation/report-2026-10.md` and `report-2024-03.md`.

- 2024-03: 7,861 of 7,861 rows match on 110 of 114 columns. 13 rows differ only on community
  board or precinct.
- 2026-10: 7,810 of 7,810 rows match. 72 rows (0.9%) differ because the City edited the record
  after CARTO loaded it. We read today's data. Example: the City now counts **25** deaths in
  October 2026; the live site shows **21**.
- Where every City field is the same, only 7 rows (2026-10) and 13 rows (2024-03) differ. All
  are places where two polygons in CHEKPEDS's own district tables overlap, and the database
  picked the other one. We pick the lowest `cartodb_id`, which matches most of the time.

## Known gaps

- `businessdistrict` is empty: CARTO refuses to share the `nyc_businessdistrict` table
  (permission denied). Needs an export from CHEKPEDS.
- `cartodb_id` is our own row number, not CARTO's.
- `city_council_2015` and `assembly_2015` are empty (legacy columns, also empty in recent CARTO rows).
  The old 2015 council lines cannot be rebuilt from the City's data.
- **District lines are NYC Planning's release 26c** (#82), from NYC Open Data, the same datasets
  BetaNYC's BoardStat uses (BoardStat#173): community districts `5crt-au7u`, City Council
  `872g-cjhh`, neighborhoods (2020 Neighborhood Tabulation Areas) `9nt8-h7nd`, police precincts
  `y76i-bdw7`, State Senate `afns-vxeu` and State Assembly `5yfv-9hkp`, all clipped to the
  shoreline. `pipeline/fetch_boundaries.py` writes them, with `boundaries.json` recording the
  release and each dataset's update time; the lines are not changed. Every crash, 2012 on, is
  placed in today's districts, so district numbers no longer match crashmapper.org, which uses
  CHEKPEDS's older CARTO copies (still in git history). What moved, against those copies, on the
  2026-11-21 build (2,057,514 mapped crashes):
  - State Senate: 28 districts, not 26. The 2022 lines, with districts 47 and 59 (about 76,000 crashes
    each); 893,883 crashes changed district.
  - Neighborhoods: the 262 NTAs of 2020 replace CHEKPEDS's 266 named neighborhoods, which were not
    NTAs. Names change (e.g. "Bushwick (East)"), so an old link to a neighborhood finds nothing.
  - Police precincts: 78, adding the 121st (Staten Island) and the 116th (Queens, 2025). 135,471
    crashes changed precinct.
  - Community boards 64,944 crashes changed, Assembly 106,920, council none (the same 26c lines
    as before).
  - 9,541 mapped crashes fall in no district (on the water, bridges or outside the city) and stay
    blank, as before.
- Boroughs (`nyc_borough`) and the vehicle crosswalk are still CHEKPEDS's CARTO copies
  (`data/reference/`).
- Basemap is OpenFreeMap "positron" (free, open). A self-hosted Protomaps basemap comes later.
- All of crashmapper.org's pages are built (epic #1): Map, Trend, Vehicle, Compare, Rank, About,
  Help, Disclaimer, Copyright, Share, Intersection and Custom Area. The original's chart pages
  were desktop-only; here phones get the same chart pages too (#30, below).
- The charts hold only the months we hold (now from November 2023). They read the data's own
  range, so adding history shows up in every view with no code change.
- Intersection: the 500 intersections with the most crashes that injured or killed someone,
  2024-11-01 to 2026-10-31, inside 90-foot circles around NYC Planning's LION street corners
  (release 26D; `fetch_intersections.py`, #62), with twin corners (less than 50 ft apart) merged
  into one place first. Picked by `pipeline/pick_intersections.py` with the original method (#63)
  and rebuilt every year by pull request (#64; every two years until #83). The list is modified by BetaNYC, not an
  official City list. NYPD crashes: https://data.cityofnewyork.us/d/h9gi-nx95. LION:
  https://www.nyc.gov/content/planning/pages/resources/datasets/lion. The site explains the list
  under Intersection on the map, on the chart pages, in About and in Help (#65), with dates and
  counts read from the list's `.json` through `meta.json`, so they change at each rebuild. Written to
  `data/reference/boundaries_wkb/nyc_highcrash_intersections.csv` (+ `.json`: window, sources,
  tie rule). CHEKPEDS's CARTO copy is kept in `data/reference/chekpeds/` for comparison;
  `data/validation/intersections-2026-11.md` compares the two.
- **Top 50 in each community board** (#83, asked for by CHEKPEDS): pick a community board on the
  map or the chart pages and its own list shows: the 50 places in that board with the most
  crashes that injured or killed someone, with the same circles, twin rule, window and tie rule
  as the 500, and the crashes, people injured and people killed (pedestrians, cyclists,
  motorists) in the window. The map rings and numbers them; tap one in the list to go there.
  Boards are NYC Planning's 26c community districts (#82). A place belongs to every board whose
  line its corner is on or inside (within 1 ft): community district lines run down streets, so
  places on a line are in two lists (Noel approved, 2026-11-21).
  **Parks and airports** (NYC Planning's 12 Joint Interest Areas: 164, 226-228, 355, 356, 480-484,
  595) get their own lists the same way (Noel, 2026-11-21), shown under their names (Central Park,
  LaGuardia Airport...). The names come from NYC Planning's own Community District Tabulation Area
  names in the 2020 NTA layer (`cdtaname`, e.g. "MN64 Central Park (JIA 64 Equivalent)"), recorded
  by `fetch_boundaries.py` in `boundaries.json`. LION has few corners in some of them, and most of
  their crashes are on highways and parkways, which have no corners (#62 leaves them out), so
  their lists are short. The `.json` reports each area's coverage (corners, crashes that injured or
  killed someone, and how many of those are in no circle), and the site says it in one sentence for
  every park and airport. On the 2026-11-21 build: 1,163 of the 1,629 such crashes inside the 12
  areas are in no circle, 939 of them on a road named as a highway, parkway, expressway or bridge.
  Crashes with no location are in no list. Written by `pick_intersections.py` to
  `data/reference/boundaries_wkb/nyc_highcrash_intersections_cd.csv` (3,206 rows: 59 boards with
  50, Central Park with 50, 11 parks and airports with 1 to 47; 608 places on a line are in two
  lists) and by `build.py` to `site/static/data/ix_cd.json` (loaded only when a board is picked). Like the 500, it is BetaNYC's list built from City data, not an official City list,
  and the site says so. Not compared with DOT's VZV Priority Intersections (`tmt9-43em`) on the
  site: that list ranks pedestrians killed or severely injured, from the Borough Pedestrian
  Safety Action Plans, and its date is not stated.
- The original's funder logos are shown as text only.
- Changed from the original after Noel's review (2026-11-19, #19): Share, Disclaimer and
  Copyright moved from the foot of Map Options into the top menu (About ▾, Help, Share), and
  every share link carries the current filters. Community boards list as "Manhattan 1 (MN01)";
  neighborhoods carry their borough ("Bay Terrace (Queens)"), set in `build.py` by a point
  inside each NTA.

## Phone layout and address search (added 2026-11-18)

- **Phone layout** (under 768px), built from the approved mockups
  (`people/noel/work/2026-11-18-crash-mapper-mobile-templates.html` in the BetaNYC workspace):
  full-screen map, menu behind a button, Map Options in a bottom sheet with folded sections,
  a stats bar that opens the full stats, a card when you tap a dot (taps look 12px around the
  finger). Checked at 320, 375 and 1400px: no sideways scroll at 320.
- **Chart pages on phones** (#30, 2026-11-20; Noel picked "the same pages"): Trend, Vehicle,
  Compare and Rank are the desktop pages in one column, with the phone app bar and menu on top
  and Chart Options in a slide-up sheet like Map Options (`src/lib/Sheet.svelte`, shared by
  both). A chart link shared from a desktop opens the same chart and areas on a phone. Vehicle
  stacks Period A over Period B; Compare keeps them side by side. The date strip labels every
  second or third year when narrow. Checked at 390×844, 360×740 and 900px wide. Before this,
  phones showed a blank map for Vehicle, Compare and Rank, and a simpler Trend.
- **Colors** now come from the original app's `scss/_variables.scss` on desktop and phone.
- **Address search** (desktop panel and phone sheet): type "250 Broadway". It reads the City's
  address file (PAD 26c, normalized by NYC Planning) in the browser; no geocoding service is
  called. Pick a result and the map zooms there. Chips for its borough, community board and
  council district filter the crashes. Those districts come from the same boundary tables as
  the crash data. Built by `pipeline/build_addresses.py` from SLAM v2's cached PAD Parquet
  (4.4 million addresses, 40 MB; the browser reads only the parts it needs).
- Check: 250 Broadway → Manhattan, CB 101, Council District 1. CB 101, Dec 2025 to Nov 2026:
  724 crashes here, 721 on the live site (3 newer November crashes).

## Run it

```bash
gh release download history -D data/raw/history       # 2012-07 to 2023-10, 89 MB (or pack_history.py)
./pipeline/fetch_soda.sh 2023-11-01 data/raw/crashes   # about 2 minutes, NYC Open Data
uv run pipeline/build.py                                # about 1 minute with the history
uv run pipeline/build_parking.py                        # illegal parking (311) from BoardStat; reuses saved months (--full: all)
uv run pipeline/fetch_pad.py                            # City address file; 709 MB download, skipped if unchanged
uv run pipeline/build_addresses.py                      # about 15 seconds
uv run pipeline/validate.py 2026-10                     # optional: compare with CARTO (districts differ since #82)
uv run pipeline/fetch_boundaries.py                     # only when NYC Planning publishes a new release (--release 26d)
uv run pipeline/fetch_intersections.py --compare        # street corners from LION; 46 MB download, once per release
uv run pipeline/pick_intersections.py --compare         # the top 500 and top 50 per board (rerun build.py after); every year, #64, #83
cd site && npm install && npm run build && npx vite preview --port 4317
```

Open http://localhost:4317/.

Tests (also run on every pull request by `.github/workflows/pr-check.yml`):

```bash
cd site && npm test          # unit tests of the SQL helpers
uv run tests/parity.py       # the site's SQL on a sample of real crashes vs the live site's numbers
```

## Where it runs

GitHub Actions (`.github/workflows/deploy.yml`) rebuilds the data every night and when run by
hand, then publishes the site to GitHub Pages:
https://betanyc.github.io/crash-mapper-nyc/. The data is built there and published with the
site; it is never committed. A push to `main` reuses the data already built that day (UTC) by
the same pipeline code and rebuilds only the site, so a code change does not ask the City for
the crashes again; with no such data it builds in full (#60). To force fresh data, run the
workflow by hand.

**Prototype, not launched.** The page carries a `noindex` tag and there is no custom domain
(a new domain's certificate is logged publicly). Anyone with the link can open it. On launch
day: remove the tag in `site/src/app.html` and add the domain.

**Every year, the top 500 intersections and the top 50 per community board are rebuilt**
(`.github/workflows/rebuild-intersections.yml`, #64, #83; every two years until #83). It checks on the
2nd of each month and acts only when the list in
`data/reference/boundaries_wkb/nyc_highcrash_intersections.json` is 12 months old or more (or when run
by hand with "force"). The window stays 24 months. It takes the newest LION release from NYC Planning, reads crashes from this
site's own published files (not from NYC Open Data), picks the new 500 and the per-board lists, and opens a pull request with
a report: the new window, how many changed, the top 10 before and after. A person merges it, and the
epic (#61) gets a dated comment. A pull request opened by a workflow does not start "PR check", so
run that by hand on the branch before merging.

## Chart pages (Trend, Vehicle, Compare, Rank)

Ported from [GreenInfo-Network/nyc-crash-mapper-chart-view](https://github.com/GreenInfo-Network/nyc-crash-mapper-chart-view)
(vis.crashmapper.org). Its links (`?view=trend&geo=...&primary=...&p1start=...`) open here, and so do
crashmapper.org map links. Checked against the live site on 2026-11-18: Rank, City Council, injuries,
top four areas 2,894 / 2,830 / 2,609 / 2,531 here against 2,893 / 2,830 / 2,609 / 2,530 there.
That check used CHEKPEDS's council lines; since #33 we use the current lines, so council numbers differ.

Data files the pipeline writes for them (`site/static/data/`):
- `crashes/<year>.parquet` (4-10 MB each, ~100 MB in all): one file per year; the browser loads
  only the years the date filter covers (`src/lib/db.js` `loadYears`). A drawn area on the chart
  pages loads every year.
- `chart.parquet` (9 MB): monthly sums per area, with the vehicle flags and the `*_by<vehicle>`
  blame columns.
- `chart_ix.parquet` (0.5 MB): the same monthly sums for the 500 intersections, one row per crash
  and circle, so a crash inside two overlapping circles counts for both, as on the original and in
  the list. Kept apart so it never counts twice in any other area. Loaded only for Intersection.
- `blame.parquet` (10 MB): the blame columns per crash, for a drawn Custom Area.
- Crashes inside a high-crash intersection carry its key (`BOROUGH, NAME|id`) in the web files only:
  `intersection` (the first circle) and `intersections` (every circle it is in, which the map's
  filter uses). `crashes_all_prod_v2.parquet` keeps exactly CARTO's 117 columns.

Icons in `site/static/img/icons/` come from the original (MIT, © 2017 CHEKPEDS).

## Layout

- `pipeline/fetch_soda.sh`: downloads crashes (h9gi-nx95) in pages.
- `pipeline/pack_history.py`: packs the one-time 2012-2023 download into the `history` release file;
  the nightly job fetches only crashes after it. Report: `data/raw/history/README.md` (local).
- `pipeline/fetch_boundaries.py`: the district lines from NYC Planning's release on NYC Open
  Data (#82). Run by hand; it stops if the datasets are on different releases. The CSVs and
  `boundaries.json` it writes are committed.
- `pipeline/fetch_intersections.py`: a 90-foot circle at every street intersection (45,447 in
  LION 26D), from NYC Planning's LION street map (#62). What counts as an intersection, and what
  is left out, is written at the top of the script. Writes to `data/cache/lion/` (not committed).
- `pipeline/pick_intersections.py`: the 500 most dangerous intersections, with the original
  method (crashes with an injury or death in 24 full months, inside each circle; top 500).
  Twin corners (less than 50 ft apart, one real crossing) are merged into one place first, so
  one crossing takes one spot; the rule is written at the top of the script. Also the top 50 in
  each community district (#83), and the counts by mode for them.
- `.github/workflows/rebuild-intersections.yml`: the yearly rebuild of the 500 and the top 50 per board (#64, #83).
- `pipeline/build.py`: DuckDB port of the nightly job; writes the Parquet and site data.
- `pipeline/build_parking.py`: illegal parking complaints to 311 for the map layer (#36), read
  from BoardStat's published files; writes `site/static/data/parking/`.
- `pipeline/validate.py`: compares with the live CARTO table.
- `site/`: SvelteKit 3, Svelte 5, MapLibre 6, DuckDB-WASM 1.32.
  - `src/lib/sql.js`: the original queries, ported. Changes are marked `CHANGED`.
  - `src/lib/db.js`: DuckDB in the browser.
  - `src/lib/address.js`, `AddressSearch.svelte`: address search.
  - `src/lib/boardix.js`, `BoardIx.svelte`: the top 50 per community board (#83), in Map Options and Chart Options.
  - `src/lib/Filters.svelte`, `Stats.svelte`, `StatsBar.svelte`: Map Options and stats.
  - `src/lib/Modal.svelte`: About, Help, Disclaimer, Copyright, Share.
  - `src/lib/NavExtras.svelte`: About ▾, Help and Share in the top menu. `src/lib/areas.js`: area names in the lists.
  - `src/lib/custom.js`: Custom Area (point-in-polygon, `custom_ids`, and `parking_custom`).
  - `src/lib/parking.js`: the illegal parking layer: when it draws circles or chips, and why.
  - `src/lib/chart/`: the chart pages. `data.js` ports the chart SQL; `ChartView.svelte` is the
    frame (Chart Options, timeline, legend); `Trend`, `Vehicle`, `Compare`, `Rank`.
    `names.js`: each area's key and label (boards and precincts take their borough from their
    number, #47; labels match the map's menus, e.g. "Queens 1 (QN01)"), and area search, which
    takes the usual short forms ("District 22", "AD 36", "114th", "QN1"; #50).
  - `tests/`: unit tests and the parity smoke test; `tests/fixtures/council22.parquet` is
    City Council 22's crashes, Nov 2025 to Oct 2026, plus a sample from elsewhere (84 KB).

## Illegal parking layer (311)

Map Options > **Illegal parking (311)** puts complaints to 311 about illegal parking on the crash
map, to compare by eye (#36; Noel's decisions, 2026-11-20). One switch: the complaints follow the
map's dates and area. Every complaint type is on; a list lets you switch types off. No scores or
correlation numbers. A 311 complaint is a report, not a proven violation; the legend, popups and
Help say so.

- **Data**: `pipeline/build_parking.py` reads BoardStat's published files
  (https://www.beta.nyc/boardstat/data/: `manifest.json`, then `detail/cd/<id>.parquet` with HTTP
  range requests, only the columns it needs), never the City's servers. It keeps Illegal Parking,
  January 2020 (BoardStat's start) through the newest crash date, rounds each point to about
  1 m, counts per point, month and type, and places each point in the crash map's own
  boundaries. One file per month in `site/static/data/parking/` (20-380 KB, 21 MB for all 83
  months; 3,013,623 complaints through 2026-11-15) plus `meta.json`. Its community board
  matches BoardStat's own for 99.5% of complaints (different boundary versions).
- **Nightly**: the deploy runs at 12:17 UTC (7:17 AM EST, 8:17 AM EDT), after BoardStat's
  nightly publishes (it starts at 5:30 AM New York time and swapped its data in by 6:16 AM on
  every night 2026-11-06 to 11-20). It keeps the months built last time in an Actions cache and
  reads again only the months that can still change (`pipeline/parking_months.py`): the three
  that BoardStat downloads whole each night, any older month whose counts changed in BoardStat's
  `agg/month_type.parquet`, and the newest month. About 51 MB a night instead of about 365 MB; a
  full read once a week, or when the code or boundaries changed.
- **Drawing** (`src/lib/parking.js`, thresholds and measurements at the top): zoomed out, circles
  add up the complaints in 40-pixel cells. From zoom 15 (14 with an area picked), stacked chips
  as in SLAM: one chip per complaint, 3 px apart, capped at 12 with the total above, as long as
  no more than 15,000 chips are in and around the view; past that, the circles stay. Tilt the
  map (right-drag or Ctrl-drag on a computer, two fingers on a phone) and the chips stand up as
  real 3D discs, one per complaint, in columns that lean and turn with the map; flat again when
  untilted. Nothing loads until the switch is on, and then only the months the date filter
  covers. A tilt and turn are kept in the link (`pitch`, `bearing`).

## Data sources

- Crashes: NYC Open Data, Motor Vehicle Collisions - Crashes (h9gi-nx95), published by NYPD:
  https://data.cityofnewyork.us/d/h9gi-nx95
- Illegal parking complaints: 311 Service Requests from 2020 to Present (erm2-nwe9), published
  by NYC 311 on NYC Open Data: https://data.cityofnewyork.us/d/erm2-nwe9 . Read through BoardStat
  (BetaNYC), whose data is under the Open Database License 1.0
  (https://opendatacommons.org/licenses/odbl/1-0/). The layer's files are **modified by
  BetaNYC** (filtered to Illegal Parking and dates, rounded, counted and placed in areas), so the
  same license and attribution apply to them; the City's dataset is the official record.
- District lines: NYC Department of City Planning, release 26c, on NYC Open Data (the six
  datasets listed under Known gaps). Not modified; crashes are placed in them by BetaNYC.
- Street intersections: NYC Department of City Planning, LION single-line street base map,
  release 26D: https://www.nyc.gov/content/planning/pages/resources/datasets/lion
  ("freely available to the public"; DCP makes no claim about its accuracy). The intersection
  circles are **modified by BetaNYC**: filtered to built streets, named, and drawn as 90-foot
  circles. DCP's file is the official record.

## License

MIT, the same license as the originals: GreenInfo Network's
[nyc-crash-mapper](https://github.com/GreenInfo-Network/nyc-crash-mapper) (© 2017 Chris Henrick) and
[nyc-crash-mapper-chart-view](https://github.com/GreenInfo-Network/nyc-crash-mapper-chart-view)
(© 2017 CHEKPEDS). Their notices are kept in [LICENSE](LICENSE).
