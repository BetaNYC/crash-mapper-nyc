# Crash Mapper — Speed, Deploy, and Modularity Review

**Date:** 2026-12-25  
**Site:** Crash Mapper (`https://betanyc.github.io/crash-mapper-nyc/`, SvelteKit 3 + Svelte 5 + MapLibre 6 + DuckDB-WASM 1.32)  
**Scope:** Full codebase, data pipeline, deploy workflows, live measurements, sister-site modularity, and a working local proof.

---

## Executive Findings & Recommendation

### Recommendation: **Option A — Keep the SvelteKit codebase and fix the architecture in place**

Do **not** do a ground-up rewrite (Option B). Crash Mapper's UI, URL compatibility, accessibility tests, and SQL parity (`site/src/lib/sql.js`, `site/tests/parity.py`, 128 unit tests) are already clean and well-tested. Almost all of the **73 s / 13.95 MB** phone load cost, **40 s / 7.88 MB** repeat-visit cost, **109 s / 21.27 MB** Trend load cost, and **15–17 min** push-deploy delay come from **four localized architectural bottlenecks**, not from SvelteKit or MapLibre:

1. **The default 1-month map does not need DuckDB-WASM at all.** Opening the map shows one month of crashes (~3,328 injury/fatality crashes across 3,074 locations in Nov 2026), yet `site/src/routes/+page.svelte:726` eagerly starts DuckDB-WASM (`7.84 MB` gzipped / `34.24 MB` raw), fetches `parquet.duckdb_extension.wasm` (`0.67 MB` from `extensions.duckdb.org`), and downloads the entire year `crashes/2026.parquet` (`3.69 MB`, 82,369 rows) sequentially *after* `map.on('load')` (`+page.svelte:645-744`, `site/src/lib/db.js:56`). Replacing the default single-month path with a compact dictionary-encoded monthly JSON (`149 KB` gzipped for all 7,105 rows of Nov 2026) plus pure-JS filtering (`site/src/lib/fastmap.js`), lazy DuckDB (`site/src/lib/db-core.js`), and code-split chart/modal chunks **cut local phone first-visit usable time from 73.01 s to 10.11 s (−86%, 7.2× faster) and wire size from 13.76 MB to 1.58 MB (−89%)**, with exact integer parity against DuckDB.
2. **Why repeat visits re-download ~7.86 MB (and why they still break every night in real browsers).** In `measure.py`'s ephemeral browser context (and private browsing / small mobile caches), every page asset caches (`0.00 MB`) *except* `duckdb-eh.*.wasm` (`7.84 MB` gz / `34.24 MB` raw), which exceeds Chromium's in-memory single-entry cache cap and re-downloads on every visit (on `#/?view=trend`, `chart.parquet` `7.30 MB` fails the same cap, totaling `15.17 MB`). In a persistent desktop profile, `duckdb-eh.wasm` *does* cache (`0.00 MB`) — **but only for 10 minutes (`Cache-Control: max-age=600` on GitHub Pages)**, after which every nightly `npm run build` writes a new file `mtime`, changing GitHub Pages' `mtime-size` ETag (`W/"6b2ed9d6-20a801a"`) and forcing every returning user to re-download the unchanged `7.84 MB` WASM binary every day. Removing DuckDB from the default map cut our local phone repeat visit from **39.80 s / 7.70 MB to 0.38 s / 0.00 MB (−99%, 105× faster)**.
3. **Direct chart links waste 4.74 MB initializing a hidden map, and `chart.parquet` (7.30 MB) is loaded whole.** Opening `#/?view=trend` mounts MapLibre and calls `refresh()` behind the `z-index: 10` chart overlay (`+page.svelte:635,744`), wasting `3.69 MB` (`2026.parquet`) + `1.05 MB` (OpenFreeMap tiles) on top of `chart.parquet` (`7.30 MB`). Lazy-initializing MapLibre only when `view === 'map'` immediately cut desktop Trend from **21.35 MB to 16.45 MB** (measured). Replacing `chart.parquet` with pre-aggregated per-boundary JSON/Parquet slices (or server-side/static monthly rollups) is the next step to eliminate DuckDB from the chart pages too.
4. **Why a push takes 15–17 minutes instead of 1.2 minutes.** `.github/workflows/deploy.yml:52` keys the reusable data cache on `data-$(date -u +%F)-${{ hashFiles('pipeline/**', 'data/reference/**') }}-`. Any push between `00:00–12:17 UTC` (evenings/mornings in NYC, before the nightly run) misses the UTC-day key, and any edit to `pipeline/**` (even unit tests or `build_codes.py`) invalidates *all* data caches — triggering a full rebuild where `pipeline/build.py` re-joins all 2.3M crashes since 2012 (`9m 35s`), `build_parking.py` (`2m 09s`), and `build_addresses.py` (`2m 06s`). When the cache hits (e.g., run `51441103232`), deploy takes **1m 15s**.

**Option A vs Option B comparison:**

| Dimension | Option A: Targeted fixes in place (Recommended) | Option B: Full rebuild (static JSON/tiles + no DuckDB) |
|---|---|---|
| Phone first visit (Map) | **10.1 s / 1.58 MB** (measured proof); ~7 s with self-hosted tiles/font subset | ~6–8 s / ~1.2 MB (estimated; same MapLibre + tiles floor of ~1.1 MB) |
| Phone repeat visit (Map) | **0.38 s / 0.00 MB** (measured proof) | ~0.4 s / 0.00 MB (estimated) |
| Multi-year / custom-area / 311 / summons | Lazy DuckDB on demand (100% SQL parity preserved) | Must re-implement SQL/spatial/range-query/CSV/address engine in JS or add a paid API server |
| Deploy time (code push) | **~1.2 min** (decouple site deploy from data build) | ~1.2 min |
| Effort & regression risk | **Low–Medium (1–2 weeks)**; keeps all 128 tests + `parity.py` | **High (6–10 weeks)**; high risk of breaking URL/SQL parity and accessibility |

---

## Second Check (same day, separate test): not ready to go live yet

**The catch.** On a slow phone (one run each, all traffic slowed, web workers too):

| | Today | This branch |
|---|---:|---:|
| First visit until the total shows | 72.3 s, 13.8 MB | **9.4 s, 1.6 MB** |
| Then the first date change (Sep to Nov 2026) | 0.1 s | **63.1 s, 12.3 MB** |

The big download did not go away; it moved to the first date change, which is the main thing people do here. **Before this goes live, write a small file for every month, not only the last three, and let `fastmap.js` add up several months.** Three months would be about 0.45 MB (estimate from 149 KB a month), a few seconds instead of 63. DuckDB stays for long ranges, the address search and the layers.

**Checked:** 600 random filter mixes, 3 queries each, `fastmap.js` against DuckDB: 1,800 of 1,800 match after the fix below. 15 click-throughs in a browser (areas, a drawn area, disks, parking, summonses, address search, a year of dates, charts and back, CSV files) act as they do today.

**Problems found in the first version, now fixed:**

1. Every injury type on and every fatality type off (or the reverse) counted people of unknown type, which today's site does not: 3,317 crashes instead of 3,003 in November 2026.
2. "Download Data (CSV)" had no table to read on the opening map.
3. Injury disks inside a drawn area failed (`custom_ids` did not exist).
4. A direct chart link did not write the full link, and forgot its area type and layers when you moved to the map.
5. The first address search could sit silent while the engine loaded. It now starts loading on focus and says so.

## Ranked Fixes by Phone Time Saved

| Rank | Fix | Phone time saved | Effort | Risk | Status |
|---:|---|---:|---|---|---|
| 1 | **Zero-DuckDB fast path for recent months (`months/YYYY-MM.json` + `fastmap.js`) + lazy `db-core.js` + parallel startup** | **−62.9 s first visit (−86%), −39.4 s repeat (−99%)** (measured) | Medium (2–3 days) | Low — exact integer parity verified against DuckDB | **Built & measured in this PR** |
| 2 | **Lazy MapLibre init on direct chart links + code-split chart views & Modal** | **~24 s on `#/?view=trend/rank/vehicle/compare`** (−4.90 MB measured on desktop) | Small (0.5 day) | Low — tested Trend → Map → Modal flow | **Built & measured in this PR** |
| 3 | **Pre-aggregate chart views by boundary (`charts/<geo>.json`) instead of `chart.parquet` (7.30 MB) + DuckDB** | **~75–85 s on chart pages** (estimated: drops 16.45 MB Trend to ~0.4–1.0 MB, no WASM) | Medium (3–4 days) | Medium — must preserve vehicle-flag combinations & blame columns (`*_by*`) | Next phase |
| 4 | **Stop shipping DuckDB's `parquet` extension from `extensions.duckdb.org` (bundle or avoid) & move hosting/CDN with immutable `Cache-Control` (e.g. Cloudflare Pages, free tier)** | **−3.5 s first DuckDB use; eliminates daily 7.8 MB ETag bust on repeat visits** (estimated) | Small (1 day) | Low — removes third-party single point of failure (`extensions.duckdb.org`) | Next phase |
| 5 | **Split `deploy.yml` into `site-deploy.yml` (push) + `data-nightly.yml` (cron/manual), reuse latest successful data artifact/release, and cache historical crash joins (`2012–2023`)** | **0 s user load; cuts push deploy from 15–17 min → 1.2 min and nightly from 17 min → ~4 min** | Small (1–2 days) | Low — removes UTC-midnight cache misses and redundant 2.3M-row spatial joins | Next phase |
| 6 | **Self-host slim NYC Protomaps/PMTiles basemap & subset/system fonts** | **~2–4 s on first visit** (saves ~0.5 MB of OpenFreeMap tiles/sprites/fonts; removes external tile dependency) | Medium (2–3 days) | Low — planned in README | Later |
| 7 | **Split `crashes/<year>.parquet` into quarterly or monthly files (or compact monthly binary) for multi-month map queries** | **~10–15 s when changing dates by 2–3 months** (avoids fetching a full 3.8 MB year for 1 extra month) | Small (1 day) | Low | Later |

*Honest trade-off of Fix #1:* If a user expands the date range past the 3 fast months (`fast_months`), DuckDB-WASM + the requested years load lazily on that click (desktop `change_dates` rose from `0.28 s / 5.13 MB` to `1.04 s / 17.87 MB`, because the WASM + `2026.parquet` cost moved from page load to first multi-month query). Users who stay on the default month — including toggling crash/vehicle types, picking any area, or drawing a custom polygon — never download DuckDB at all.

---

## Deploy & Operations Analysis

- **Merge-to-live timing:** Measured from recent `deploy.yml` runs: **1m 15s** when the data cache hits (run `51441103232`: 37 s build + 21 s deploy), vs **15m 42s–17m 18s** on cache miss (run `51845545385`: `fetch_crashes.py` 1m 29s, `build.py` 9m 35s, `build_parking.py` 2m 09s, `build_summons.py` 31 s, `build_addresses.py` 2m 06s, `npm run build` 13 s, upload+deploy 36 s).
- **Why pushes miss the cache:** `.github/workflows/deploy.yml:52` includes both UTC date (`$(date -u +%F)`) and `hashFiles('pipeline/**', 'data/reference/**')`. Pushes before 12:17 UTC (evening/morning NYC) always miss; edits to pipeline tests or `build_codes.py` invalidate crashes, parking, summons, and addresses together.
- **What happens when a data source is down:**
  - *NYC Open Data (`h9gi-nx95` crashes)*: `fetch_crashes.py` retries 6× via `soda.py`, then exits non-zero; `deploy.yml` stops cleanly and the **live site stays unchanged** on yesterday's deploy.
  - *BoardStat (`beta.nyc/boardstat/data/`)*: `build_parking.py` has `continue-on-error: true` (`deploy.yml:125`). If down, the site ships with cached parking months (or without parking if cache was evicted).
  - *NYPD summons (`57p3-pdcj` / `bme5-7ty4`)*: `continue-on-error: true` + 25 min timeout (`deploy.yml:158-162`), backed up monthly to GitHub Release `history` (`summons-pulls.tgz`, `check-summons.yml:112`).
  - *NYC Planning PAD (`planninglabs.nyc3.digitaloceanspaces.com`)*: cached in Actions (`pad-*`), **no `continue-on-error`** — if the cache expires and DigitalOcean Spaces is down, the whole deploy fails (safe for live site, blocks deploys).
  - *Runtime external SPOFs*: `tiles.openfreemap.org` (basemap), `extensions.duckdb.org` (Parquet WASM extension whenever DuckDB runs!), `fonts.googleapis.com` / `fonts.gstatic.com`, `player.vimeo.com` (Help videos).
- **Rollback:** GitHub Pages has no 1-click UI rollback; undo requires `git revert` + push to `main` (1.2 min if cache hits, 17 min if cache misses) or re-running the `deploy` job of a prior workflow run while its artifact is still within retention.
- **Single-computer dependencies:** **None** for Crash Mapper's own deploy (runs fully in GitHub Actions; only `SOCRATA_APP_TOKEN` secret). However, the 311 Illegal Parking layer reads BoardStat's published files, which *are* built nightly by a launchd job on one office Mac (`deploy.yml:15`).
- **Host recommendation:** GitHub Pages works and is free, but its forced `Cache-Control: max-age=600` + `mtime`-based ETags bust repeat-visit caches daily. Moving static hosting to **Cloudflare Pages ($0/mo free tier, unlimited bandwidth, custom `_headers` with `Cache-Control: public, max-age=31536000, immutable` on `/_app/immutable/*`)** — or keeping GitHub Pages once the default view is <1.6 MB and DuckDB is lazy — eliminates daily WASM re-downloads.

---

## Modularity & Cross-Site Sharing

### Jobs mixed inside Crash Mapper
- **`site/src/routes/+page.svelte` (1,165 lines before this PR):** mixes URL hash routing for 5 views, MapLibre lifecycle, crash rendering, 3 overlay controllers, station houses, board top-50 rings, polygon drawing, desktop/phone layouts, and CSV export in one monolith. Splitting into dedicated SvelteKit routes (`/`, `/trend`, `/vehicle`, `/compare`, `/rank`) or view controllers would make code-splitting automatic.
- **`pipeline/build.py` (484 lines):** rebuilds all 2.3M historical rows from scratch on every run instead of splitting immutable pre-2024 spatial-joined history from incremental recent crashes, and mixes boundary GeoJSON export + intersection JSON export + crash Parquet generation.

### Code duplicated across the four BetaNYC sites (read-only audit of BoardStat, BikeStat, SLAM)

| Shared capability | Crash Mapper | Sister sites | Shareable? | What would be lost by sharing |
|---|---|---|---|---|
| **Polite Socrata client** | `pipeline/soda.py` | BikeStat `pipeline/soda.py` (same origin), BoardStat `Soda`, SLAM `net.py` | **Yes — Python package (`betanyc-soda`)** | Minimal; tiny config differences (User-Agent, curl vs requests). |
| **PAD address normalizer & matcher** | `pipeline/fetch_pad.py`, `build_addresses.py`, `site/src/lib/address.js` | SLAM `padmatch.py` / `transform.py` | **Yes — shared Python + JS spec/package** | SLAM carries extra misspelling/place-name folding (`_EXTRA`, `_PLACE`) that Crash Mapper's exact prefix search doesn't need. |
| **Stacked 2D chips + 3D columns (`fill-extrusion` / WebGL)** | `site/src/lib/piles.js`, `parking.js`, `overlay.svelte.js` | BikeStat `chips.js`, BoardStat `piles.js`, SLAM `c311Display.js` + `columns.js` (WebGL2 custom layer!) | **Partially — pure math/geometry helper (`@betanyc/map-piles`)** | Each site has deliberate visual differences (square vs circular vs marked disks, capped vs SLAM's WebGL2 uncapped towers, side-by-side offsets). Over-abstracting risks coupling releases across 4 sites. |
| **NYPD station houses + NYC DCP boundary fetcher** | `pipeline/build_stations.py`, `fetch_boundaries.py`, `site/src/lib/stations.js` | BikeStat `fetch_station_houses.py`, `fetch_boundaries.py`, `stations.js` | **Yes — shared data artifact / small package** | Release-pinning cadence differs if one site upgrades DCP `26d → 27a` ahead of another. |
| **DuckDB-WASM loader (`db.js`)** | `site/src/lib/db.js` | BikeStat `db.js`, BoardStat `lib.js` / `loadplan.js` | **Yes — tiny `@betanyc/duckdb-loader`** | Only needed where DuckDB remains; lazy loading + parallel fetch benefits all three. |
| **GoatCounter privacy-safe analytics & NYSDS tokens** | `static/js/betanyc-count.js`, `app.css` | BikeStat, SLAM, BoardStat `analytics.js` | **Yes — copy/package** | BoardStat uses GA4 (`analytics.js`) rather than GoatCounter; themes differ (CHEKPEDS red/orange/marine vs NYSDS blue bar). |

---

## What Was Not Tested

- **Real mobile hardware / Safari iOS / Firefox:** All browser measurements ran in headless Chromium on macOS with Playwright's 1.6 Mbps / 150 ms / 4× CPU throttling (`measure.py` and `scripts/bench.py`). WebKit/Safari cache eviction and iOS memory limits for 34 MB WASM were not measured directly.
- **Address search (`addresses.parquet`, 39.84 MB) range-read timing on phone:** `addresses.parquet` was not copied into `site/static/data/` (39.84 MB) and address-lookup latency was not timed.
- **Custom drawn area on chart pages (`blame.parquet` + all 15 years ~100 MB):** Not timed live on phone.
- **Traffic summons layer (`summons/*.parquet`) and Injury disks (`inj=1`) 3D frame rate:** Unit/parity tests ran; GPU fps on a real phone in 3D tilted mode was not measured.
- **Full `pipeline/build.py` end-to-end execution:** Per rules (be quiet with City/State/OSM servers), no full data build was run; `build.py --fast-months-only` was run on the copied `2026.parquet` and verified against DuckDB.
- **Automated axe-core browser scan:** Existing `site/tests/nysds.test.mjs` and `dialogs.test.mjs` passed, and all 7 viewports passed zero-overflow/zero-error checks, but `axe-core` is not yet wired into this repo (open issue #130).

---

## Ideas for Future Features (Out of Scope for This Speed Review)

- Add `axe-core` Playwright checks to `pr-check.yml` (open issue #130).
- Replace `chart.parquet` (7.30 MB) with pre-aggregated per-boundary JSON files so Trend/Vehicle/Compare/Rank also open in <5 s on a slow phone with zero DuckDB.
- Use SLAM's WebGL2 custom layer (`columns.js`) if 3D pile counts grow past MapLibre `fill-extrusion` polygon limits.
- Pin `pr-check.yml` and `deploy.yml` so `build.py` reads pre-joined historical crashes (`2012–2023`) from the `history` release instead of re-running 6 spatial joins on 2.0M historical crashes every night.

---

# Appendix A: Functional Contract

Every behavior the site provides today, which any fix or rebuild must preserve.

| # | Area | Contract requirement | Code reference | Tested by |
|---:|---|---|---|---|
| 1 | **Pages / Views** | 5 views in top nav (desktop) and slide-out drawer (phone): Map, Trend, Vehicle, Compare, Rank; plus 5 modals: About, Help, Disclaimer, Copyright, Share (URL copy + Facebook + Twitter). | `site/src/routes/+page.svelte:41-45,795-1035`, `Modal.svelte` | `dialogs.test.mjs` (modal/sheet); no E2E view nav test |
| 2 | **Default Map View** | Full-screen MapLibre map (OpenFreeMap `positron`, center `[-73.96, 40.71]`, zoom 10.5 desktop / 10 phone), opens on previous calendar month (`def`), citywide, all 6 injury/fatality types on, all 8 vehicles on, `noInjuryFatality=false`. | `+page.svelte:117-125,650-745` | `fastmap.test.mjs`, `parity.py` (SQL only); no E2E test |
| 3 | **Crash Dots & Colors** | Grouped by `(latitude, longitude, on_street_name, cross_street_name)`, `has_geom=true`. Color: `#e31a1c` fatality, `#fd8d3c` injury, `#fecc5c` none. Radius: `<=1→4, <=2→6, <=3→8, <=5→10, >8→12`. Fatality dots draw on top, smaller circles above bigger. | `sql.js:103-122`, `+page.svelte:268-281,664-677` | `injuries.test.mjs` (`#110` color), `parity.py` (counts) |
| 4 | **Crash Details Popup / Card** | Clicking/tapping a dot (12 px pad on phone, 3 px desktop) shows every crash group at that point: total crashes, on/cross street, injured & killed by pedestrian/cyclist/motorist/unknown. | `+page.svelte:520-550,860-875` | No test |
| 5 | **Stats Bar & Phone Stats Sheet** | Bottom strip (desktop 120 px) / bottom button + slide-up Sheet (phone): date range (`dayRange` capped at `maxDate`), Total Crashes, Fatalities & Injuries breakdown (Cyclist, Ped, Motorist, Unknown, Total), scrollable Contributing Factors (top 5 excluding `Unspecified` on phone sheet; full scrollable list on desktop with `tabindex="0"`), Legend. Disclaimer note: map may differ from stats due to unlocated NYPD records. | `StatsBar.svelte`, `Stats.svelte`, `sql.js:10-16,125-144` | `sql.test.mjs`, `parity.py`, `fastmap.test.mjs` |
| 6 | **Date Range Filter** | Start/End Year & Month selects, clamped to `[minMonth, maxMonth]`; Start > End auto-adjusts the other end. Loads years/months on demand. | `Filters.svelte:57-76`, `db.js:52-72` | `sql.test.mjs` |
| 7 | **Boundary Filter & Combobox** | 9 boundary types: Citywide, Borough, Community Board, City Council District, Neighborhood (NTA), NYPD Precinct, Assembly District, Senate District, Intersection (top 500), plus Custom. Single WAI-ARIA combobox (`AreaCombo.svelte`) with substring/short-form search (`QN1`, `114th`, `Queens Blvd`, `Bruckner`), arrow keys, Enter, Escape, live match count. Map click picks area over crash dots (`#27`); clicking empty space inside picked area unpicks. | `Filters.svelte:124-156`, `AreaCombo.svelte`, `combo.js`, `chart/names.js`, `+page.svelte:407-446,700-735` | `combo.test.mjs`, `search.test.mjs`, `names.test.mjs`, `sql.test.mjs` |
| 8 | **Custom Drawn Areas (Up to 2)** | Draw up to 2 polygons (click points, click first point or double-click to finish), rename (≤40 chars), redraw, remove. Shared between Map and Chart pages (`drawn.svelte.js`). Map unions both without double-counting; charts show each separately. Drawing from a chart page returns to that chart page with prior filters intact. | `DrawnAreas.svelte`, `drawn.js`, `drawn.svelte.js`, `custom.js`, `+page.svelte:448-493` | `drawn.test.mjs` |
| 9 | **Crash Type & Vehicle Filters** | 6 person-harm toggles (cyclist/motorist/pedestrian × fatality/injury) + `No Injury / Fatality` (mutually exclusive). Unknown people included when all 3 types of that harm are on. 8 vehicle toggles (`car`, `truck`, `motorcycle`, `bicycle`, `suv`, `busvan`, `scooter`, `other` which also matches rows with no vehicle flags). | `Filters.svelte:159-203`, `sql.js:27-61` | `sql.test.mjs`, `boardix.test.mjs` (`aria-pressed`), `fastmap.test.mjs` |
| 10 | **Show as Disks (Injury/Death Disks)** | Switch inside Filter by Crash Type (`inj=1`). Hides crash dots; draws 1 round disk per person hurt (`#fd8d3c`) or killed (`#e31a1c`, on top), with person-type marks (none/dot/stripe/cross), +2 px radius (`EXTRA_R`), capped at 12 flat, uncapped proportional 3D columns when tilted on shared height scale with other overlays. | `injuries.js`, `piles.js`, `overlay.svelte.js`, `Filters.svelte:175-193` | `injuries.test.mjs`, `piles.test.mjs` |
| 11 | **Top Intersections (Per Board & 500)** | Off by default (`top=1` in link). When a Community Board (or 12 JIA parks/airports) is picked, lists up to 50 worst intersections from `ix_cd.json` with 24-month counts and JIA coverage note, draws numbered rings on map, tap list to fly to corner, click ring for counts + crash dots below without unpicking board. Intersection boundary shows 500-list context + Help/Rank links. | `BoardIx.svelte`, `boardix.js`, `ixlist.js`, `+page.svelte:504-540` | `boardix.test.mjs`, `ixlist.test.mjs` |
| 12 | **Illegal Parking (311) Layer** | Switch (`parking=true`), off by default. Follows map dates & area. Grid circles (40 px cells) zoomed out; round blue stacked chips (`#2359a8`) zoomed in (≥15 or ≥14 with area, ≤15,000 chips); 3D columns when tilted (`pitch ≥ 10°`). Complaint-type checkboxes + All on/off. Side-by-side left of summons/disks when combined. Disclaimer: report, not proven violation. | `parking.js`, `overlay.svelte.js`, `Filters.svelte:220-249` | `parking.test.mjs`, `piles.test.mjs` |
| 13 | **Traffic Summonses (NYPD) & Station Houses** | Switch (`summons=true`), off by default. Follows map dates & area. Square chips colored by 5 vehicle groups with dark outline; proportional 3D columns when tilted. Vehicle-type checkboxes + All on/off/Bike types only + BikeStat link. Cards show plain-English NYS DMV code words (`violation-codes.json`), NYC/NYCTRR merged. Turns on 78 NYPD station house blue shields (`#2359a8`, ignores filters). Never downloads/exposes license plates. | `summons.js`, `piles.js`, `stations.js`, `violation-codes.json`, `pipeline/check_no_plates.py` | `summons.test.mjs`, `piles.test.mjs`, `stations.test.mjs` |
| 14 | **Address Search (Offline PAD)** | Debounced (250 ms) prefix query over `addresses.parquet` via DuckDB HTTP range requests — nothing typed leaves the browser. Zooms to picked address with marker and offers Borough, Community Board, and Council District filter chips from the same DCP 26d boundaries. | `AddressSearch.svelte`, `address.js`, `pipeline/build_addresses.py` | No unit test for `address.js` |
| 15 | **CSV Data Download** | Downloads filtered crashes as `crashes_<start>_<end>.csv` with 18 columns (`cartodb_id`, `socrata_id`, streets, UTC ISO timestamp, lat/lng, borough, zip, counts, contributing factors, vehicle types). | `sql.js:147-155`, `+page.svelte:570-580` | No test |
| 16 | **Full-Screen Map, Folding Panels & 3D Button** | `⤢` button hides Options, Stats, Legend (Escape restores); individual fold controls for each panel; legend starts folded on phone or height < 500 px. `3D` button eases pitch to `60°` or back to `0°`/north. State persisted in hash (`full=true`, `hide=...`, `pitch`, `bearing`). | `panels.js`, `+page.svelte:205-225,810-910` | `panels.test.mjs`, `boardix.test.mjs` (`#121`) |
| 17 | **Chart Pages (Trend, Vehicle, Compare, Rank)** | Desktop 2-column and phone 1-column + Chart Options bottom sheet (`#30`). Timeline brush (1 period on Trend, 2 periods A/B on Compare & Vehicle). **Trend:** single period, dual-axis (areas left, citywide/borough benchmark right), 1/3/6/12-month aggregation, hover tooltip. **Vehicle:** Citywide + drawn + picked areas, injuries & deaths, stacked bars + 3 blame pies per period, interactive legend + hover/tap tooltip. **Compare:** Period A vs B totals, % change ("Up from 0"), per-person dot grids (non-citywide). **Rank:** 24-month ranked cards with sparklines + worst intersection; picking/drawing an area shows its top 20 intersections (`ix_<geo>.json`, `ix_all.json`). | `site/src/lib/chart/*.svelte`, `data.js`, `names.js` | `names.test.mjs`, `search.test.mjs`, `picks.test.mjs`, `boardix.test.mjs`, `parity.py` (Trend SQL only); no chart UI tests |
| 18 | **Link Compatibility** | Must open: legacy `crashmapper.org` hash links (`#/?lat=&lng=&zoom=&startDate=&endDate=&geo=&identifier=&cinj=...&lngLats=...`), legacy `vis.crashmapper.org` query links (`?view=trend&geo=...&primary=...&p1start=...`), pre-`#47` split board/precinct names (`canonicalKey`), ignored legacy `injc=` and `sh=1`, `?utm_source=` without losing hash (`#52`), and new keys (`parking`, `summons`, `inj`, `top`, `pitch`, `bearing`, `full`, `hide`, `lngLats2`, `area1`, `area2`, `uinj`, `ufat`). | `+page.svelte:126-182`, `drawn.js`, `panels.js`, `chart/names.js` | `drawn.test.mjs`, `panels.test.mjs`, `names.test.mjs`, `injuries.test.mjs`, `stations.test.mjs` |
| 19 | **Accessibility & NYSDS** | Bundled `@nysds/styles` 1.24.0 tokens only (no CDN, no NYS header/footer/logo/fonts), Roboto + Poppins fonts, WCAG 2.2 AA contrast (≥4.5:1 text, ≥3:1 graphics), 3 px `:focus-visible` ring, native `<dialog>` focus trap + Escape + focus return, phone Sheet focus management, `aria-pressed`/`aria-current`/`aria-checked`/`aria-live`. | `app.css`, `+layout.svelte`, `Modal.svelte`, `Sheet.svelte`, `AreaCombo.svelte`, `Filters.svelte` | `nysds.test.mjs`, `dialogs.test.mjs`, `boardix.test.mjs`, `parking.test.mjs`, `summons.test.mjs`, `injuries.test.mjs`; no live axe run yet (`#130`) |
| 20 | **Responsive Viewports** | Must work cleanly with zero horizontal scroll at `377×580`, `390×844`, `466×678`, `669×820`, `820×1180`, `951×537`, and `1440×900`. Sideways phones (`max-height: 499px`) use phone layout. | `+page.svelte:640-645`, CSS media queries | Verified in this review (7/7 viewports); no CI test yet (`#26`) |
| 21 | **Credits, Disclaimers & Privacy** | Credits for NYPD (`h9gi-nx95`), NYC 311 via BoardStat (ODbL 1.0, `erm2-nwe9`), NYPD Moving Violation B Summons (`57p3-pdcj`, `bme5-7ty4`), NYS DMV (`q4hy-kbtf`), NYC DCP Bytes 26d, PAD 26d, LION 26D, NYPD Precincts, CHEKPEDS/GreenInfo/MIT license. Legal disclaimer, "report not proven violation", "enforcement record not a crash", "NYPD's point for the block or corner". Privacy: GoatCounter (`betanyc-count.js`) sends host + path only (no query/hash, skips localhost); address search never leaves the browser; no license plates anywhere. | `Modal.svelte`, `Filters.svelte`, `static/js/betanyc-count.js`, `pipeline/check_no_plates.py` | `nysds.test.mjs`, `summons.test.mjs`, `injuries.test.mjs`, `stations.test.mjs`, `check_no_plates.py` |

---

# Appendix B: Raw Measurements

## 1. Live Site (`measure.py`, 3-run median, 2026-12-25)

Phone = 390×844, 1.6 Mbps, 150 ms RTT, 4× CPU. Desktop = 1440×900, unthrottled. Matches `BASELINE.md` closely (`73.22 s / 13.95 MB` vs baseline `73 s / 13.95 MB`).

| Page | Device | First: FCP / LCP / last byte / size (reqs) | Repeat: FCP / last byte / size | Top hosts (MB, first visit) |
|---|---|---|---|---|
| `/` (Map) | Desktop | 0.27 s / 0.27 s / 2.19 s / **14.25 MB** (40) | 0.04 s / 0.41 s / **7.86 MB** | `betanyc.github.io` 12.43, `tiles.openfreemap.org` 1.05, `extensions.duckdb.org` 0.67, `fonts.gstatic.com` 0.07 |
| `/` (Map) | Phone | 3.92 s / 5.46 s / **73.22 s** / **13.95 MB** (38) | 0.70 s / **40.51 s** / **7.88 MB** | `betanyc.github.io` 12.43, `tiles.openfreemap.org` 0.76, `extensions.duckdb.org` 0.67, `fonts.gstatic.com` 0.07 |
| `#/?view=trend` | Desktop | 0.44 s / 0.44 s / 5.88 s / **21.56 MB** (41) | 0.07 s / 2.53 s / **15.17 MB** | `betanyc.github.io` 19.75, `tiles.openfreemap.org` 1.05, `extensions.duckdb.org` 0.67 |
| `#/?view=trend` | Phone | 3.91 s / 9.89 s / **109.16 s** / **21.27 MB** (39) | not run | `betanyc.github.io` 19.75, `tiles.openfreemap.org` 0.76, `extensions.duckdb.org` 0.67 |
| `#/?view=rank` | Desktop | 0.30 s / 0.70 s / 1.65 s / **21.57 MB** (42) | not run | `betanyc.github.io` 19.76, `tiles.openfreemap.org` 1.05, `extensions.duckdb.org` 0.67 |
| `#/?view=vehicle` | Desktop | 0.27 s / 3.03 s / 3.12 s / **21.57 MB** (51) | not run | `betanyc.github.io` 19.76, `tiles.openfreemap.org` 1.05, `extensions.duckdb.org` 0.67 |

## 2. Live Site User Actions & Phase Breakdown (`scripts/bench.py`)

Totals verified on every run: default Nov 2026 citywide = **3,328** crashes (3,074 locations); motorist injury off = **1,335**; Community Board 306 (BK06) = **40**.

| Action (click → new numbers on screen) | Live Desktop (3-run median) | Live Phone (run 1*) | Bytes transferred (Desktop / Phone) |
|---|---:|---:|---|
| Initial load to usable (`Total Crashes` visible) | **2.14 s** | **73.9 s** | 14.25 MB / 13.95 MB |
| 1. Toggle crash type (`motorist injury` off) | **0.07 s** | **0.09 s** | 0.00 MB / 0.00 MB |
| 2. Pick area (`Community Board` → `BK06` / 306) | **0.16 s** | **1.55 s** | 0.17 MB / 0.18 MB (`community_board.geojson`) |
| 3. Change dates (`Start Year` 2026 → 2025) | **0.33 s** | **24.01 s** | 5.24 MB / 4.71 MB (`2025.parquet` + map tiles) |
| 4. Turn on `Illegal parking (311)` (13 months) | **0.33 s** | **22.87 s** | 4.93 MB / 4.43 MB (`parking/meta.json` + 13 monthly parquets) |
| 5. Open `Trend` chart | **1.52 s** | **38.91 s** | 7.36 MB / 7.31 MB (`chart.parquet`) |

*\*Phone live action run 2 timed out on sheet scroll before the scroll-into-view fix; run 1 completed all 5 actions cleanly and matches wire-time expectations (`MB × 8 / 1.6 Mbps`).*

### Where the 73.0 s on a Slow Phone Goes (Local Baseline Phase Trace)

| Window | Duration | What is happening |
|---|---:|---|
| `0.00 → 3.63 s` | **3.6 s** | HTML + `nodes/2.js` (`443 KB` gz / `1,581 KB` raw) + CSS + Roboto font → First Contentful Paint |
| `3.58 → 9.17 s` | **5.6 s** | MapLibre worker + OpenFreeMap `positron` style, sprites, glyphs, vector tiles (`0.76 MB`) → `map.on('load')` |
| `9.17 → 9.47 s` | **0.3 s** | `meta.json` (starts *only after* `map.on('load')`) |
| `9.47 → 49.43 s` | **40.0 s** | `connect()` fetches `duckdb-browser-eh.worker.js` + `duckdb-eh.wasm` (`7.70 MB` gz / `34.24 MB` raw) + 4× CPU WASM compile/instantiate |
| `49.43 → 68.21 s` | **18.8 s** | `loadYears()` fetches `crashes/2026.parquet` (`3.69 MB`, starts *only after* `connect()` resolves) |
| `68.21 → 73.01 s` | **4.8 s** | `extensions.duckdb.org/v1.4.3/wasm_eh/parquet.duckdb_extension.wasm` (`0.67 MB`) + Parquet decode (82,369 rows) + 3 SQL queries + MapLibre GeoJSON draw |

## 3. Repeat-Visit Cache Diagnostic (Live Site)

| Context | Visit 1 wire | Visit 2 wire | What re-downloaded on Visit 2 |
|---|---:|---:|---|
| Playwright `new_context()` (ephemeral memory cache, same as `measure.py` / incognito) | 12.33 MB* | **7.84 MB** | `duckdb-eh.9ubY-jlA.wasm` (`7.842 MB` gz / `34.243 MB` raw) — exceeds memory-cache single-entry cap; page assets = `0.00 MB` |
| Playwright `launch_persistent_context()` (disk cache, within 10 min) | 12.33 MB* | **0.00 MB** | Cached on disk while `Cache-Control: max-age=600` is fresh (`304 Not Modified` on matching ETag) |
| Real user next day (after nightly `deploy.yml`) | 14.25 MB | **~12.0 MB** | GitHub Pages ETag `W/"6b2ed9d6-20a801a"` encodes deploy `mtime` (`2026-12-25 21:02:14Z`); every nightly `npm run build` changes `mtime` and invalidates `duckdb-eh.wasm` + `2026.parquet` + JS |

*\*Page + DuckDB worker ResourceTiming sum (excludes cross-origin TAO-masked `extensions.duckdb.org` 0.67 MB and MapLibre worker tiles).*

## 4. Local Before vs After Proof (`scripts/bench.py --serve-dir site/build`, 3-run median)

Both BEFORE (unmodified `main`) and AFTER (this PR's `fastmap.js` + `months/YYYY-MM.json` + lazy `db-core.js` + code-split charts/modal + lazy MapLibre on chart routes) were built locally with `npm run build` and served by the same gzip + `max-age=600` static server through the same byte-counting/throttling proxy.

| Scenario | Metric | Local BEFORE | Local AFTER | Delta |
|---|---|---:|---:|---:|
| **Phone, Map, First visit** | FCP / LCP | 3.63 s / 5.34 s | 3.79 s / 6.22 s | +0.16 s / +0.88 s |
| **Phone, Map, First visit** | **Usable (`3,328` crashes shown)** | **73.01 s** | **10.11 s** | **−62.90 s (−86%, 7.2× faster)** |
| **Phone, Map, First visit** | **Last byte / Wire size** | **72.72 s / 13.76 MB** | **9.93 s / 1.58 MB** | **−62.79 s / −12.18 MB (−89%)** |
| **Phone, Map, Repeat visit** | **Usable / Wire size** | **39.80 s / 7.70 MB** | **0.38 s / 0.00 MB** | **−39.42 s (−99%) / −7.70 MB (−100%)** |
| **Phone, Map, Actions** | Toggle `motorist injury` off | 0.09 s* (0.00 MB) | **0.10 s (0.00 MB)** | Parity, zero DuckDB |
| **Phone, Map, Actions** | Pick `Community Board` → `BK06` | 1.55 s* (0.18 MB) | **1.50 s (0.18 MB)** | Parity, zero DuckDB |
| **Desktop, Map, First visit** | **Usable / Wire size** | **1.33 s / 14.05 MB** | **0.57 s / 1.87 MB** | **−0.76 s (2.3×) / −12.18 MB (−87%)** |
| **Desktop, Map, Repeat visit** | **Usable / Wire size** | **0.68 s / 7.70 MB** | **0.18 s / 0.00 MB** | **−0.50 s (3.8×) / −7.70 MB (−100%)** |
| **Desktop, Map, Query time** | In-browser query (`speedText`) | 792 ms | **2 ms** | **396× faster** |
| **Desktop, Map, Actions** | Toggle type / Pick CB 306 | 0.17 s / 0.18 s | **0.08 s / 0.15 s** | Faster, zero DuckDB |
| **Desktop, Map, Actions** | Change dates (Start Year → 2025) | 0.28 s (5.13 MB) | **1.04 s (17.87 MB)** | Lazy DuckDB + 2025/2026 paid on first multi-year query |
| **Desktop, Map, Actions** | Turn on `Illegal parking (311)` | 0.35 s (4.93 MB) | **0.26 s (4.42 MB)** | −0.09 s (parallel fetch) |
| **Desktop, Map, Actions** | Open `Trend` from Map | 1.74 s (7.34 MB) | **1.34 s (7.39 MB)** | −0.40 s |
| **Desktop, Direct `#/?view=trend`** | **Usable / Wire size** | **2.29 s / 21.35 MB** | **2.08 s / 16.45 MB** | **−0.21 s / −4.90 MB (−23%)** |
| **Main JS bundle (`nodes/2.js`)** | Raw / Gzipped | 1,581 KB / 443 KB | **1,182 KB / 331 KB** | **−399 KB raw / −112 KB gz (−25%)** |

*\*Live phone run 1 baseline.*

### Parity & Regression Checks Passed
- `site/tests/fastmap.test.mjs`: **4/4 passed**, including exact integer parity (`total_crashes`, all 10 injury/fatality columns, dot count, dot crash sum, and every contributing factor count) against DuckDB `sql.js` across 5 real Nov 2026 queries (citywide, CB 306, CC 22 ped+cyc injury, Brooklyn `noInjuryFatality` + `other` vehicle, motorist injury off).
- `uv run site/tests/parity.py`: **passed** (`Council 22 = 572 crashes, 695 injured, 6 killed; citywide sample 661; map dots 572; trend 572`).
- All 7 required viewports (`377×580`, `390×844`, `466×678`, `669×820`, `820×1180`, `951×537`, `1440×900`): **0 page errors, 0 px horizontal overflow, exact `3,328` crashes shown**.
- Direct `#/?view=trend` → switch to Map → open About modal: **0 page errors, lazy MapLibre + lazy Modal verified**.
