---
title: NYC Crash Mapper
created: 2026-11-18
type: readme
status: active
tags: [crash-mapper, chekpeds]
---

# NYC Crash Mapper

NYC Crash Mapper is a partnership between [CHEKPEDS](https://chekpeds.com) and [BetaNYC](https://beta.nyc). CHEKPEDS owns it
and created it (crashmapper.org). BetaNYC builds, hosts and maintains it with CHEKPEDS. This is version 2.0, rebuilt in 2026 with
open source tools and NYC Open Data. It maps every crash the City has published, 2012-07-01 to the latest City data (#33).

**Open the map:** https://crashmapper.nyc/

**Report generated:** 2026-11-18
**Last revised:** 2026-12-30 (the partnership, and the address crashmapper.nyc)
**Data current as of:** 2026-11-18 (NYC Open Data pull; latest crash 2026-11-15)

## What it proves

1. **Same data model.** `data/crashes_all_prod_v2.parquet` has the same 117 columns, names and
   order as CHEKPEDS's CARTO table `crashes_all_prod_v2`, rebuilt from NYC Open Data by porting
   the nightly job (`GreenInfo-Network/nyc-crash-mapper-etl-script`, `main.py`).
2. **Same answers.** The site counts in plain JavaScript (`site/src/lib/data/`). The original app's
   SQL (`sql_queries.js`), ported to DuckDB, is the answer key (`site/tests/old/`): thousands of random
   questions get the same numbers from both. Community Board 306 with "pedestrian injury," Dec 2025 to Nov 2026, returns
   73 crashes, 74 pedestrians injured, 80 people injured: the same as crashmapper.org's query.
   (Checked with CHEKPEDS's district lines. Since #82 the districts are NYC Planning's lines (26d since #101),
   so district numbers can differ from crashmapper.org's; see Known gaps.)
3. **No server, no database in the browser.** The site loads the few small files a question needs
   (one month of crashes is about 55 KB) and adds them up in milliseconds.

## How it matches (checked row by row against the live CARTO table)

See `data/validation/report-2026-10.md` and `report-2024-03.md`.

- 2024-03: 7,861 of 7,861 rows match on 110 of 114 columns. 13 rows differ only on community
  board or precinct.
- 2026-10: 7,810 of 7,810 rows match. 72 rows (0.9%) differ because the City edited the record
  after CARTO loaded it. The rebuild reads today's data. Example: the City now counts **25** deaths in
  October 2026; crashmapper.org shows **21**.
- Where every City field is the same, only 7 rows (2026-10) and 13 rows (2024-03) differ. All
  are places where two polygons in CHEKPEDS's own district tables overlap, and the database
  picked the other one. The rebuild picks the lowest `cartodb_id`, which matches most of the time.

## Known gaps

- `businessdistrict` is empty: the original `nyc_businessdistrict` table is not public
  (permission denied). Needs an export from CHEKPEDS.
- `cartodb_id` is the rebuild's own row number, not CARTO's.
- `city_council_2015` and `assembly_2015` are empty (legacy columns, also empty in recent CARTO rows).
  The old 2015 council lines cannot be rebuilt from the City's data.
- **District lines are NYC Planning's release 26d** (#101; 26c from #82 until 2026-12-06), from
  NYC Planning's Bytes of the Big Apple files, shoreline-clipped: community districts (`nycd`),
  City Council (`nycc`), 2020 Neighborhood Tabulation Areas (`nynta2020`), police precincts
  (`nypp`), State Senate (`nyss`) and State Assembly (`nyad`), each
  `https://s-media.nyc.gov/agencies/dcp/assets/files/zip/data-tools/bytes/<folder>/<stem>_26d.zip`
  (Last-Modified 2026-11-12). The same layers are on NYC Open Data (`5crt-au7u`, `872g-cjhh`,
  `9nt8-h7nd`, `y76i-bdw7`, `afns-vxeu`, `5yfv-9hkp`). `pipeline/fetch_boundaries.py` downloads
  each zip once into `data/cache/bytes/`, checks the release in each shapefile's own metadata
  (`<resEd>26D</resEd>`) and the id field, and stops on anything else, so one build uses one
  release. `boundaries.json` records the release, each file's URL, Last-Modified and ETag, the
  neighborhoods' boroughs (`BoroName`, #95) and the Joint Interest Area names. BetaNYC turns each
  file into the map's projection (EPSG:2263 to WGS 84) and uses the number or name as the
  identifier; the lines are not otherwise changed. Every crash, 2012 on, is placed in today's
  districts, so district numbers no longer match crashmapper.org, which uses CHEKPEDS's older
  CARTO copies (still in git history).
  - **26c to 26d** (2026-12-06, 2,057,146 crashes with a point): 1 crash changes council
    district, 8 change neighborhood, 8 change State Senate district, none change community
    board, precinct or Assembly district. The largest line changes are about 2,900 m² (Council
    District 31 and the JFK Airport NTA). The top 50 per board did not need a rebuild.
  - **Against CHEKPEDS's copies** (2026-11-21 build, 2,057,514 mapped crashes): State Senate has
    28 districts, not 26 (893,883 crashes changed); the 262 NTAs of 2020 replace CHEKPEDS's 266
    named neighborhoods (an old neighborhood link finds nothing); precincts add the 121st and
    the 116th (135,471 changed); community boards 64,944 changed, Assembly 106,920, council none.
  - 9,541 mapped crashes fall in no district (on the water, bridges or outside the city) and stay
    blank, as before.
  - **A newer release**: `rebuild-intersections.yml` runs `fetch_boundaries.py --check` every
    month and puts in its run summary which release NYC Open Data and Bytes carry (#98). Moving
    is a person's call: `fetch_boundaries.py --release <new>`, `fetch_pad.py`, then rebuild.
- Boroughs (`nyc_borough`) and the vehicle crosswalk are still CHEKPEDS's CARTO copies
  (`data/reference/`).
- Basemap is OpenFreeMap "positron" (free, open). A self-hosted Protomaps basemap comes later.
- All of crashmapper.org's pages are built (epic #1): Map, Trend, Vehicle, Compare, Rank, About,
  Help, Disclaimer, Copyright, Share, Intersection and Custom Area. The original's chart pages
  were desktop-only; here phones get the same chart pages too (#30, below).
- The charts hold only the months it holds (now from November 2023). They read the data's own
  range, so adding history shows up in every view with no code change.
- Intersection: the 500 intersections with the most crashes that injured or killed someone,
  2024-11-01 to 2026-10-31, inside 90-foot circles around NYC Planning's LION street corners
  (release 26D; `fetch_intersections.py`, #62), with twin corners (less than 50 ft apart) merged
  into one place first. Picked by `pipeline/pick_intersections.py` with the original method (#63)
  and rebuilt every year by pull request (#64; every two years until #83). The list is modified by BetaNYC, not an
  official City list. NYPD crashes: https://data.cityofnewyork.us/d/h9gi-nx95. LION:
  https://www.nyc.gov/content/planning/pages/resources/datasets/lion. The site explains the list
  under Intersection on the map, on the chart pages, in the glossary and in What BetaNYC changed (#65), with dates and
  counts read from the list's `.json` through `meta.json`, so they change at each rebuild. Written to
  `data/reference/boundaries_wkb/nyc_highcrash_intersections.csv` (+ `.json`: window, sources,
  tie rule). CHEKPEDS's CARTO copy is kept in `data/reference/chekpeds/` for comparison;
  `data/validation/intersections-2026-11.md` compares the two.
- **Top 50 in each community board** (#83, asked for by CHEKPEDS): pick a community board on the
  map and turn on **Top intersections** (#119, off at first, `top=1` in the link), and its own list shows: the places in that board (up to 50; parks and airports have fewer) with the most
  crashes that injured or killed someone, with the same circles, twin rule, window and tie rule
  as the 500, and the crashes, people injured and people killed (pedestrians, cyclists,
  motorists) in the window. The map rings and numbers them, and the legend says what the rings are;
  tap one in the list to go there, or click a ring for its rank, name and counts (#106; any crash
  dots under the ring are listed below its counts, and a ring click never un-picks the board).
  Boards are NYC Planning's 26d community districts (#82, #101). A place belongs to every board whose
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
- **Top 20 in any area, on Rank** (#123, asked for by a tester): each card names the area's worst
  intersection, and picking an area (or two) swaps the cards for its top 20, with the same circles,
  twin rule, window, tie rule and line rule as the lists above. The page's filters and dates do not
  change them, and it says which months they cover. Every boundary type but Intersection:
  community boards use the first 20 of their top 50; the other six come from
  `data/reference/boundaries_wkb/nyc_highcrash_intersections_areas.csv` (`pick_intersections.py`,
  step 6), which `build.py` writes as `ix_<type>.json`, loaded only when that type is picked. All
  areas have 20 but 54 of the 262 neighborhoods, mostly parks and cemeteries. The board list that was in the chart pages' side panel is gone; the map keeps it.
- **Areas people draw** (#86, #124, #125, asked for by a tester): up to two, each with a name people
  can change. One list (`src/lib/drawn.svelte.js`) serves the map and the chart pages, so an area
  stays until it is removed; `DrawnAreas.svelte` is the same block in Map Options and Chart Options.
  Drawing from a chart page goes back to that page, with its dates and filters as they were. Vehicle, and
  Compare for two time periods, show Citywide, then the drawn areas, then the picked ones; Trend gives each one its own
  line (dashed, dotted). The map adds the two together and counts a crash in both once. Links:
  `lngLats` (the original's key) and `area1`, `lngLats2` and `area2`; old one-shape links still open.
  **Rank** lists a drawn area's top 20 from `nyc_highcrash_intersections_all.csv`
  (`pick_intersections.py`, step 7: every place with a counted crash, worst first), which `build.py`
  writes as `ix_all.json` (1.5 MB, about 0.3 MB sent), loaded only on Rank with a drawn area. A place is in the
  area when its corner is inside the shape.
- **Compare: two areas, or two time periods** (#156, a tester saw no easy way to compare two areas). Two buttons on top of the page.
  "Two areas, same dates" is what Compare opens on: one date bar (Period A's dates) and the areas side by side, picked or drawn,
  with no citywide numbers. "Two time periods" is the original page, unchanged. The link says which: `compare=areas` or
  `compare=periods`. A link to Compare without it is from before, and opens on two time periods. `tests/browser/compare.py` goes through it start to end.
- **Trend shows one set of dates** (#125): one chart, Period A's dates. Period B stays in the link for
  Compare and Vehicle. Its axes now say "People injured", "killed" or both; the original said
  "Crashes", but the numbers add up people.
- **Vehicle's numbers beside the pointer** (#127): the words sit next to the slice, or above the finger.
  A vehicle in the legend is a button: point at it or pick it, and it lights in every pie with its
  number under each, so a keyboard reaches them all.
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
- **Pick an area by typing** (Filter by Boundary; #66, then #107): once a boundary type is
  chosen, one field lists its areas. Type to narrow it ("Queens Blvd", "Bruckner", "QN1",
  "114th"; the same matching as the chart pages), then click, tap, or use the arrow keys and
  Enter. Pick "All" or clear the field to show every area. An area picked on the map, from a link or from the
  address chips shows its name in the field. `src/lib/AreaCombo.svelte`, logic in
  `src/lib/combo.js`. The chart pages use the same field (#126); there each pick adds an area, up to two. Before #107 a search box narrowed a separate menu below it.
- **Address search** (desktop panel and phone sheet): type "250 Broadway". It reads the City's
  address file (PAD, normalized by NYC Planning Labs, from the same release as the district
  lines: 26d; #97) in the browser; no geocoding service is
  called. Pick a result and the map zooms there. Chips for its borough, community board and
  council district filter the crashes. Those districts come from the same boundary tables as
  the crash data. Built by `pipeline/build_addresses.py` from the PAD Parquet `fetch_pad.py`
  writes (it reads Planning Labs' `geosearch-data/<release>/` folder, never `latest`, and both
  stop if the file's version is not the district release)
  (4.4 million addresses, 40 MB; the browser reads only the parts it needs).
- **The link keeps the address** (#159): `address=250 BROADWAY, Manhattan`, after the `#` like everything else. Opening it
  looks the address up in the address file again (`address.js` `findAddress`) and puts back the pin, the address and its
  chips; the map stays where the link put it. The street and borough must match, or the map opens without an address.
  Clearing the search takes it out. `tests/browser/address.py` goes through it.
- Check: 250 Broadway → Manhattan, CB 101, Council District 1. CB 101, Dec 2025 to Nov 2026:
  724 crashes here, 721 on crashmapper.org (3 newer November crashes).

## Run it

```bash
gh release download history -D data/raw/history       # 2012-07 to 2023-10, 89 MB (or pack_history.py)
uv run pipeline/fetch_crashes.py 2023-11-01 data/raw/crashes  # about 2 minutes, NYC Open Data, 2 s between pages
uv run pipeline/build.py                                # about 1 minute with the history
uv run pipeline/build_parking.py                        # illegal parking (311) from BoardStat; reuses saved months (--full: all)
uv run pipeline/fetch_summons.py                        # NYPD summons counts; about 105 months, 10-60 min the first time; skips unchanged
uv run pipeline/build_summons.py                        # about 10 seconds
uv run pipeline/build_stations.py                       # NYPD station houses (--verify data/cache/pad/pad.parquet after a new PAD)
uv run pipeline/check_no_plates.py                      # stops if a license plate column is in site/static/data
uv run pipeline/fetch_pad.py                            # City address file; 709 MB download, skipped if unchanged
uv run pipeline/build_addresses.py                      # about 15 seconds
uv run pipeline/validate.py 2026-10                     # optional: compare with CARTO (districts differ since #82)
uv run pipeline/fetch_boundaries.py                     # only when NYC Planning publishes a new release (--release 27a; --check reports)
uv run pipeline/fetch_intersections.py --compare        # street corners from LION; 46 MB download, once per release
uv run pipeline/pick_intersections.py --compare         # the top 500 and top 50 per board (rerun build.py after); every year, #64, #83
cd site && npm install && npm run build && npx vite preview --port 4317 --host  # --host: reachable from other machines
```

Open http://localhost:4317/.

Tests (also run on every pull request by `.github/workflows/pr-check.yml`):

```bash
cd site && npm test          # unit tests
uv run tests/parity.py       # the counting, new and old, on a sample of real crashes vs crashmapper.org's numbers
```

## Where it runs

https://crashmapper.nyc/, on GitHub Pages (old betanyc.github.io/crash-mapper-nyc links go there). The data and the site go out apart (#142):

- **The data** (`.github/workflows/data.yml`, "Refresh the data") is built every night and when run by hand,
  then kept in the GitHub release `data` (the last four, `scripts/data_store.sh`), never committed. It then
  starts the next one. If a source is down the run stops and the last good data stays. Data with a file missing
  or empty, or with a month gone, over 1% fewer crashes, or a month over 20% down from the last kept data, is not
  kept (`pipeline/check_data.py`; crashes, parking complaints and summonses).
- **If the City really took that many back**, say so once, for one run: `gh workflow run data.yml -f fewer_ok=true`. That
  goes for a month that is gone too. A month of summonses the last kept data did not have either is one NYPD has not
  published, and stops nothing. Crashes and parking complaints come every month: a month with none between two others is never kept.
- **1.0's scripts go out too, for now** (#152): someone who comes back with the old page still in the browser gets a working page.
- **The site** (`.github/workflows/deploy.yml`, "Build and deploy") runs on every push to `main`. It takes the
  newest kept data, checks it, builds the pages and publishes. It asks no City server for anything, so a
  change to a page still goes out when they are down.
- **A change to the pipeline or the reference tables** needs new data first. The push then starts "Refresh
  the data" by itself, and the change is live when that is done. The live site stays as it is until then.
- **To force fresh data**, run "Refresh the data" by hand.
- **To undo**, run "Put back a saved version" (`put-back.yml`). It turns off "Build and deploy", the only workflow that
  publishes, and stops its runs. "Refresh the data" keeps running but cannot publish until someone turns the other on again.

**Not in Google, on purpose.** Every page carries a `noindex` tag (`site/src/app.html`), which asks search engines to
leave the site out. It stays on after launch: BetaNYC wants the site kept out of Google. Do not remove it.
Anyone with the link can open the site.

**Every year, the top 500 intersections, the top 50 per community board and the top 20 per area are rebuilt**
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
crashmapper.org map links. Checked against crashmapper.org on 2026-11-18: Rank, City Council, injuries,
top four areas 2,894 / 2,830 / 2,609 / 2,531 here against 2,893 / 2,830 / 2,609 / 2,530 there.
That check used CHEKPEDS's council lines; since #33 the site uses the current lines, so council numbers differ.

Their numbers come from the small files below. `chart.parquet`, `chart_ix.parquet` and `blame.parquet`
(monthly sums per area, per intersection circle, and the blame columns per crash) are still built: the
tests check the new counting against them.

## The small files the site reads (`site/static/data/packs/<build>/`)

`pipeline/build_packs.py` cuts them from the Parquet files the other build scripts write. It asks no
server, so it also runs on a saved copy of the site: `uv run pipeline/build_packs.py [data folder]`.

Every build gets a folder of its own, named by a checksum of its input, and `meta.json` says which one is out.
A page reads `meta.json` once and stays with that build, so files of two nights are never added up or joined.
A page left open past a new night says "New data came out while this page was open" and offers to load it.
When another version of the site was put back, it says "This page changed" and offers to load it again.
A month with nothing in it between two others stops the build: it was lost on the way, it is not a 0.
(Not for a month of summonses NYPD itself has not published, see "New year" below.)

- **Crashes** are cut three ways: one file per month, per year, and per community board. The site picks
  the fewest new bytes (`site/src/lib/data/plan.js`): a short range reads months, a long one years, a long
  one in one area only the boards that area touches. Crashes that hurt or killed someone (`hurt`, about a
  quarter) are apart from the others (`none`), since the map's first view counts only the first kind.
- `hurtx`, `nonex` and `parkingx` hold, row for row, what only the CSV download or a pile's card needs.
- **Totals** (`totals/citywide.json`, about 270 KB for every month since 2012, and one per borough): crashes
  and people per month, vehicle types and harm. Any dates and filters are a sum of its rows, so a long
  range shows its numbers first and its dots after. The chart pages' city and borough lines read them too.
- **Rank** (`rank/<boundary>.json`), **parking** and **summons** (month, year, board), and **address**
  (1,024 files by house number, so one search reads one file of about 50 KB).
- `index.json`: every file's size, each board's box, and the boards each area touches.
- The `.bin` files are packed columns (`pipeline/packed.py`, `site/src/lib/core/packed.js`, from the core
  BetaNYC's maps share). GitHub Pages gzips them.

Check the counting: `cd site && node tests/same_numbers.mjs 2400` (about a minute and a half, on built data).
A crash inside a high-crash intersection carries its key (`BOROUGH, NAME|id`): `intersections` lists every
circle it is in (#63). `crashes_all_prod_v2.parquet` keeps exactly CARTO's 117 columns.

Icons in `site/static/img/icons/` come from the original (MIT, © 2017 CHEKPEDS).

## Layout

- `pipeline/soda.py`: the polite NYC Open Data client (one request at a time, 2 s apart, app
  token, Retry-After on 429 and 503), from BetaNYC/bikestat (#96).
- `pipeline/fetch_crashes.py`: downloads crashes (h9gi-nx95) in pages and checks them against
  `count(*)` (#96). `fetch_soda.sh` is a one-line shim that runs it.
- `pipeline/fetch_summons.py`, `build_summons.py`: traffic summonses (#84); see below.
- `pipeline/build_stations.py`: NYPD station houses (#99); see below.
- `pipeline/check_no_plates.py`: the last guard against license plate columns, before the data is kept and before it goes out.
- `pipeline/check_data.py`: is a built data folder whole? Asked before data is kept and after it is read back.
- `pipeline/pack_history.py`: packs the one-time 2012-2023 download into the `history` release file;
  the nightly job fetches only crashes after it. Report: `data/raw/history/README.md` (local).
- `pipeline/fetch_boundaries.py`: the district lines from NYC Planning's Bytes of the Big Apple
  files (#82, #101). Run by hand; it stops if a file is on another release. `--check` reports a
  newer release (#98). The CSVs and `boundaries.json` it writes are committed.
- `pipeline/fetch_intersections.py`: a 90-foot circle at every street intersection (45,447 in
  LION 26D), from NYC Planning's LION street map (#62). What counts as an intersection, and what
  is left out, is written at the top of the script. Writes to `data/cache/lion/` (not committed).
- `pipeline/pick_intersections.py`: the 500 most dangerous intersections, with the original
  method (crashes with an injury or death in 24 full months, inside each circle; top 500).
  Twin corners (less than 50 ft apart, one real crossing) are merged into one place first, so
  one crossing takes one spot; the rule is written at the top of the script. Also the top 50 in
  each community district (#83), the top 20 in every other area (#123), every place for drawn areas (#124), and the counts by mode for them.
- `.github/workflows/rebuild-intersections.yml`: the yearly rebuild of the 500 and the top 50 per board (#64, #83).
- `pipeline/build.py`: DuckDB port of the nightly job; writes the Parquet and site data. The crashes up to
  the history's cutoff are joined to their districts once and kept (`data/cache/joined/`).
- `pipeline/build_parking.py`: illegal parking complaints to 311 for the map layer (#36), read
  from BoardStat's published files; writes `site/static/data/parking/`.
- `pipeline/validate.py`: compares with the live CARTO table.
- `pipeline/build_packs.py`: the small files the site reads; see above.
- `site/`: SvelteKit 3, Svelte 5, MapLibre 6.
  - `src/lib/data/`: the data. `store.js` loads files, `plan.js` picks them, `crashes.js` counts the map and
    the CSV, `points.js` the layers, `months.js` the charts; `ask.js` puts them together for the pages.
  - `src/lib/core/`: a pinned copy of the core BetaNYC's maps share (`CORE.json` names the commit). Do not edit it here.
  - `src/routes/+page.svelte`: the page; it only puts the parts together. `src/lib/ui/`: `Desktop`, `Phone`, `Legend`,
    `SpotCard` (what a tap shows on a phone; `popups.js` on a desktop) and `ChartPages` (loaded when first opened).
  - `src/lib/crashmap.svelte.js`: the map's state and what each choice does.
  - `src/lib/state/link.js`: everything a shared link keeps, read and written in one place.
  - `src/lib/layers/`: one file per map layer (`dots`, `areas`, `drawing`, `houses`, `rings`, `piles`), each with `add` and
    `update`; `basemap.js` stacks them. `overlay.svelte.js` draws parking, summonses and disks: circles, piles, 3D, side by side.
  - `src/lib/LoadNotes.svelte`: what is loading, and what did not load, with "Try again".
  - The street map comes from another server (OpenFreeMap). When it does not answer, `basemap.js` draws the crashes and layers on
    empty ground and the page says so. The numbers never wait for it.
  - `src/lib/address.js`, `AddressSearch.svelte`: address search.
  - `src/lib/boardix.js`, `BoardIx.svelte`: the top 50 per community board (#83), in Map Options; `boardix.js` also reads the top 20 lists for Rank (#123).
  - `src/lib/Filters.svelte`, `Stats.svelte`, `StatsBar.svelte`: Map Options and stats.
  - `src/routes/about/`: About, a page of its own (#154): CHEKPEDS's text word for word (`tests/about.test.mjs` compares it), and
    the one glossary, what is counted about visits (**name any new server the site asks for files there**), and how AI tools were
    used. The crash dates under the title come from `meta.json`. `about/changes/`: **what BetaNYC changed**, by dataset; when a pipeline script changes what it does to
    the data, change that page too. `src/lib/ui/AboutShell.svelte` is their frame. `src/lib/state/place.js` keeps the way back and
    where the menu there goes: the same view and filters as from the map (`link.js` `menuLinks`).
  - `src/lib/Modal.svelte`: Help (videos and how-to steps only) and Share.
  - `src/lib/ui/TopBar.svelte`, `PhoneBar.svelte`, `Drawer.svelte`: the top bar and the menu of every page (#155). `src/lib/areas.js`: area names in the lists.
  - `src/lib/drawn.js`, `drawn.svelte.js`, `DrawnAreas.svelte`: the areas people draw: the link, the list, the buttons (#86).
  - `src/lib/parking.js`: the illegal parking layer: when it draws circles or chips, and why.
  - `src/lib/summons.js`: the traffic summons layer: words, filters, card, colors by vehicle group.
  - `src/lib/piles.js`: summons piles colored by group, and 3D columns as tall as their count (from BikeStat).
  - `src/lib/opening.js`: where the map opens when a link names no place: the whole city, in the part of the map you can see.
  - `src/lib/panels.js`: full-screen map and folding panels, and their keys in the link.
  - `src/lib/stations.js`: the NYPD station houses layer (from BikeStat).
  - `src/app.css`, `src/routes/+layout.svelte`: NYSDS tokens with CHEKPEDS's colors (#100).
  - `src/lib/chart/`: the chart pages. `data.js` has the fields and labels; `ChartView.svelte` is the
    frame (Chart Options, timeline, legend); `Trend`, `Vehicle`, `Compare`, `Rank`.
    `names.js`: each area's key and label (boards and precincts take their borough from their
    number, #47; labels match the map's menus, e.g. "Queens 1 (QN01)"), and area search, which
    takes the usual short forms ("District 22", "AD 36", "114th", "QN1"; #50).
  - `tests/`: unit tests and the parity smoke test; `tests/old/` is the original SQL, the answer key;
    `tests/browser/` compares two builds link by link, blocks each file, times a slow phone, opens the page on the nights around New Year, opens 1.0's old page on the new site, checks About and the bar and look of every page, goes Back and Forward (`back.py`, #148), and closes every kind of pop-up by its X (run by hand); `tests/fixtures/council22.parquet` is
    City Council 22's crashes, Nov 2025 to Oct 2026, plus a sample from elsewhere (84 KB).

## Illegal parking layer (311)

Map Options > **Illegal parking (311)** puts complaints to 311 about illegal parking on the crash
map, to compare by eye (#36; Noel's decisions, 2026-11-20). One switch: the complaints follow the
map's dates and area. Every complaint type is on; a list lets you switch types off. No scores or
correlation numbers. A 311 complaint is a report, not a proven violation; the legend, popups and
About say so.

- **Data**: `pipeline/build_parking.py` reads BoardStat's published files
  (https://www.beta.nyc/boardstat/data/: `manifest.json`, then `detail/cd/<id>.parquet` with HTTP
  range requests, only the columns it needs), never the City's servers. It keeps Illegal Parking,
  January 2020 (BoardStat's start) through the newest crash date, rounds each point to about
  1 m, counts per point, month and type, and places each point in the crash map's own
  boundaries. One file per month in `site/static/data/parking/` (20-380 KB, 21 MB for all 83
  months; 3,013,623 complaints through 2026-11-15) plus `meta.json`. Its community board
  matches BoardStat's own for 99.5% of complaints (different boundary versions).
- **Nightly**: the data run starts at 12:17 UTC (7:17 AM EST, 8:17 AM EDT), after BoardStat's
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

## Traffic summons layer (NYPD)

Map Options > **Traffic summonses (NYPD)** puts NYPD's moving-violation (B) summonses, every
vehicle category, on the crash map to compare by eye (#84; Noel's decisions, 2026-12-06). It
follows the map's dates and area; a list switches vehicle types on and off (All on, All off,
Bike types only, with a link to BikeStat). No scores or correlation numbers. A point is
"NYPD's point for the block or corner, not the exact spot" (a LION 26D check put 85% of
bike-type summons points on a street corner), and a summons is an enforcement record, not a
crash; the legend, card and About say so.

- **Data**: `pipeline/fetch_summons.py` asks NYC Open Data to count the summonses per point,
  vehicle category, law and code, one month at a time (`$group`; about 21,000 rows a month
  instead of about 50,000 summonses), through `soda.py` (2 s apart, Retry-After honored), and
  checks every month against `count(*)`. It never asks for `reg_plate_num` or `reg_state_cd`.
  A dataset whose `rowsUpdatedAt` has not changed is not asked again; an interrupted pull
  resumes. `pipeline/build_summons.py` takes a month in both datasets from Year to Date, leaves
  points outside the city or at 0/0 off the map (counted), rounds each point to about 1 m,
  joins points within about 3 m (BikeStat's `merge_points`), and places each point in the crash
  map's own districts. One file per month in `site/static/data/summons/` plus `meta.json`.
  2018-01 to 2026-09 as of 2026-12-06: 6,135,186 summonses (4,654 with no usable point), 11.6 MB.
- **Words for the codes** (#122): NYPD publishes none, so `pipeline/build_codes.py` joins NYPD's
  codes to NYS DMV's [Traffic Tickets Issued: Four Year Window](https://data.ny.gov/d/q4hy-kbtf)
  and writes `site/src/lib/violation-codes.json`. Exact matches only, by law; a code with no match
  shows alone. As of 2026-12-23, 99.7% of the summonses have words. A code already in the file
  keeps its words when DMV's four years no longer list it. Cards show the words first; About lists every code. The words load with the first summonses, not with the map.
- **Once a month** (`.github/workflows/check-summons.yml`, #136), on the 3rd: runs `build_codes.py` and
  opens a pull request if the words changed (a person reads the "check by hand" list and merges;
  run "PR check" by hand first), and runs `check_summons.py`, which opens an issue if the site is
  missing a month NYPD has. It also copies the saved pulls to the release `history`
  (`summons-pulls.tgz`). Nothing leaves GitHub. Run it any time from the Actions tab.
- **New year** (#136): NYPD's Year to Date file starts over, and last year reaches the Historic file
  later. `fetch_summons.py` keeps last year's months from its last pull until Historic has them. If the
  Actions cache with that pull is lost, the data run starts from the monthly copy. A month that is in neither
  file yet does not stop the build: the site says "NYPD has not published December 2026 yet". A date that has
  not come yet (a wrong year) is left out, for summonses and for crashes, also from a pull saved long ago.
  `pipeline/test_new_year.py` runs the real pipeline on made-up data for five nights around January 1.
- **Nightly**: the data run keeps the raw pulls in an Actions cache, so most nights it reads only
  the two datasets' metadata. If NYC Open Data is down the site ships with the saved months.
  `check_no_plates.py` stops the run if a plate column name is anywhere in the built data.
- **Drawing**: the same engine as parking (`overlay.svelte.js`, thresholds in `parking.js`).
  Summons chips are small squares colored by vehicle group, with a dark outline (BikeStat's
  approach, palettes.js set 8): car or SUV teal, truck or bus purple, bicycle light blue,
  e-bike, e-scooter or moped pink, other or unclear codes (MCL, ZZZ, DBIKE, ATV) white
  (`GROUPS` in `summons.js`; contrast and color-blind checks in `tests/piles.test.mjs`). Zoomed
  out, the summons circles are CHEKPEDS's marine (#105b63). Parking chips are round and blue.
  A flat pile stops at 12, its colors in proportion past that (`src/lib/piles.js`, from
  BikeStat). Tilted, summons columns are square and as tall as their count, the tallest in view
  scaled to 300 px (40% of the map's height on a short screen), one solid band per vehicle
  group, a dark rim on each band. Before 2026-12-06 every pile was one dark color and every
  column stopped at 12 discs, so a point with 1,103 summonses (6th Ave and W 23rd St, Nov 2025
  to Sep 2026) looked the same as one with 27 (#102). With both on, the two piles at one spot stand side by
  side (parking left, summons right), so each pile is its own count and neither hides the
  other. One pile colored by layer was the other option; it was not picked because its height
  would add up two different things.
- **Link**: `summons=true`.

## Full-screen map (#102, 2026-12-06)

The full-screen map button (⤢, under the zoom buttons; on a phone under MapLibre's zoom buttons)
hides Map Options, the stats bar and the layer legend at once, and brings them back as they
were; Escape also brings them back. Each panel folds on its own too: the legend's –, **Hide
stats** above the stats bar (a **Show stats** button brings it back), and the Map Options
heading (the sidebar shrinks to its heading). On a phone, or a screen under 500 px tall, the
legend starts folded as a small **Legend** button. The link keeps it: `full=true`, and
`hide=options,stats,legend` for the panels folded on their own (`src/lib/panels.js`).

## Injury and death disks

Map Options > Filter by Crash Type > **Show as disks** (`inj=1`): one disk per person hurt or
killed, piled where the crash was, in place of the crash dots (#118). Injured people are the
crash dots' orange, killed people their red, on top. A mark gives the person type: none for
pedestrians, a dot for cyclists, a stripe for motorists, a cross for unknown. The old choice to
count crashes instead is gone, and an old link's `injc=` is ignored. The **3D** button under the
zoom buttons tilts the map so every pile stands up as a column (#121).

## NYPD station houses

Shown with **Traffic summonses (NYPD)** (#120): a blue shield (#2359a8, the NYSDS blue, never red) at
each of NYPD's 78 precinct station houses, as in BikeStat (#99, BikeStat #8). No switch of its own
(an old link's `sh=1` is ignored); it ignores every filter. The card shows the name, address
and one source line, no numbers. Data: `data/reference/nypd_station_houses.json`, BikeStat's
list (NYPD's precincts page, read 2026-12-04, placed with PAD), re-checked against PAD 26d by
`build_stations.py --verify` (every building's BIN in PAD 26d, every point within 60 m of it).

## Design (NYSDS)

BetaNYC's version of the NYS Design System, as BikeStat and the POPS map use it (#100):
`@nysds/styles` 1.24.0 tokens bundled (no CDN), CHEKPEDS's colors as the theme and the named
tokens in `src/app.css`, Roboto loaded from Google
Fonts, a 3px focus ring, and text at WCAG 2.2 AA (`--marine-light` #18868f → #13707a, hints
#888 → #595959). No State
header, footer, logo or fonts. Visits are counted with BetaNYC's GoatCounter script
(`static/js/betanyc-count.js`, host and path only). `tests/nysds.test.mjs` checks all of it.

**One look on every page (#155).** A light bar on top with the logo, the title and the whole menu; dark grey panels with
off-white text; off-white buttons that turn yellow-orange when on; yellow-orange links; Roboto. Every color, shadow and font has its
name in `src/app.css`: a part's own `<style>` uses the names and never a color (`tests/theme.test.mjs`). The bar and the menu are
one file each, for the map, the chart pages and About: `TopBar.svelte` (computer), `PhoneBar.svelte` and `Drawer.svelte` (phone).
Data colors are not part of the look: the scripts that draw them hold them, and the same test compares the names.
Signs such as ▾ and ☰ use the computer's own font (class `sign`): Roboto's would be 53 KB more on a first visit.

## Data sources

- Crashes: NYC Open Data, Motor Vehicle Collisions - Crashes (h9gi-nx95), published by NYPD:
  https://data.cityofnewyork.us/d/h9gi-nx95
- Illegal parking complaints: 311 Service Requests from 2020 to Present (erm2-nwe9), published
  by NYC 311 on NYC Open Data: https://data.cityofnewyork.us/d/erm2-nwe9 . Read through BoardStat
  (BetaNYC), whose data is under the Open Database License 1.0
  (https://opendatacommons.org/licenses/odbl/1-0/). The layer's files are **modified by
  BetaNYC** (filtered to Illegal Parking and dates, rounded, counted and placed in areas), so the
  same license and attribution apply to them; the City's dataset is the official record.
- District lines: NYC Department of City Planning, Bytes of the Big Apple, release 26d,
  shoreline-clipped (the six files listed under Known gaps):
  https://www.nyc.gov/content/planning/pages/resources/datasets . **Modified by BetaNYC**:
  turned into WGS 84 and given an identifier; the lines are not otherwise changed. Crashes,
  complaints and summonses are placed in them by BetaNYC. DCP's files are the official record.
- Addresses: NYC Department of City Planning's Property Address Directory (PAD), release 26d, as
  normalized by NYC Planning Labs for GeoSearch:
  https://planninglabs.nyc3.digitaloceanspaces.com/geosearch-data/26d/labs-geosearch-pad-normalized.csv .
  Modified by BetaNYC (columns kept, streets keyed, districts added).
- Traffic summonses: NYPD, Moving Violation B Summons (Year to Date) (57p3-pdcj) and (Historic)
  (bme5-7ty4), on NYC Open Data: https://data.cityofnewyork.us/d/57p3-pdcj ,
  https://data.cityofnewyork.us/d/bme5-7ty4 . **Modified by BetaNYC** (counted per point,
  category, law and code; no plates; rounded, joined and placed in areas). NYPD's datasets are
  the official record.
- NYPD station houses: NYPD, Precincts,
  https://www.nyc.gov/site/nypd/bureaus/patrol/precincts-landing.page , read 2026-12-04 by
  BetaNYC's BikeStat; placed on the map by BetaNYC with PAD 26d. NYPD's page is the official
  record.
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
