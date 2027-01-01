# NYC Crash Mapper

NYC Crash Mapper is a free, open source map of every traffic crash New York City has published since July 2012.

**Open the map: [crashmapper.nyc](https://crashmapper.nyc/)**

[What's changed](WHATS-CHANGED.md) lists every change to the site, newest first. It is also [a page on the site](https://crashmapper.nyc/about/whats-changed/).

NYC Crash Mapper is a partnership between two New York City organizations:

- **[CHEKPEDS](https://chekpeds.com)** owns NYC Crash Mapper and created it. CHEKPEDS is a nonprofit, founded in 2005, that works for pedestrian safety in New York City.
- **[BetaNYC](https://beta.nyc)** builds, hosts and maintains it with CHEKPEDS. In 2026, BetaNYC rebuilt the tool as version 2.0, with open source tools and NYC Open Data.

Use it to see where crashes happen, who gets hurt, and whether a street gets safer over time. It is made for neighbors, advocates, community boards, journalists, agencies, and elected officials.

## What you can do with it

- **Map:** see crashes by date, by who was hurt or killed, and by type of vehicle. Search for an address, pick a district, or draw up to two areas of your own.
- **Trend:** follow injuries and deaths month by month, and set an area against the whole city or a borough.
- **Vehicle:** see which types of vehicles were in the crashes that hurt people.
- **Compare:** put two areas, or two time periods, side by side.
- **Rank:** see how areas of the same kind rank, and up to 20 of the worst intersections in each one.
- **More layers:** illegal parking complaints made to 311, and NYPD traffic summonses.
- **Share and download:** a link keeps your dates, filters, and areas, and you can download the crashes you picked as a spreadsheet (CSV).

Districts include boroughs, community boards, City Council districts, neighborhoods, police precincts, and State Senate and Assembly districts. Every page works on a phone.

## Questions, bugs, and ideas

- Found a bug, or want something new? [Open an issue](https://github.com/BetaNYC/crash-mapper-nyc/issues).
- Want to help with the code? Open a pull request against `main`. Tests run on every one. If a reader would notice the change, add it on top of [WHATS-CHANGED.md](WHATS-CHANGED.md).
- Questions about the site or the code: [lab@beta.nyc](mailto:lab@beta.nyc).
- Questions for CHEKPEDS: [excom@chekpeds.com](mailto:excom@chekpeds.com).

## Where the data comes from

The site is rebuilt every night. BetaNYC modified the data to put it on the map, and [What BetaNYC changed](https://crashmapper.nyc/about/changes/) says how, dataset by dataset. The publisher's own dataset is always the official record.

| What | Publisher and dataset |
|---|---|
| Crashes | NYPD, [Motor Vehicle Collisions - Crashes](https://data.cityofnewyork.us/d/h9gi-nx95) (`h9gi-nx95`) |
| Illegal parking complaints | NYC 311, [311 Service Requests from 2020 to Present](https://data.cityofnewyork.us/d/erm2-nwe9) (`erm2-nwe9`), through BetaNYC's [BoardStat](https://github.com/BetaNYC/BoardStat) |
| Traffic summonses | NYPD, Moving Violation B Summons, [Year to Date](https://data.cityofnewyork.us/d/57p3-pdcj) (`57p3-pdcj`) and [Historic](https://data.cityofnewyork.us/d/bme5-7ty4) (`bme5-7ty4`) |
| Words for the violation codes | New York State DMV, [Traffic Tickets Issued: Four Year Window](https://data.ny.gov/d/q4hy-kbtf) (`q4hy-kbtf`) |
| Police station houses | NYPD, [Precincts](https://www.nyc.gov/site/nypd/bureaus/patrol/precincts-landing.page) |
| District lines | NYC Department of City Planning, [Bytes of the Big Apple](https://www.nyc.gov/content/planning/pages/resources/datasets) |
| Street corners | NYC Department of City Planning, [LION](https://www.nyc.gov/content/planning/pages/resources/datasets/lion) |
| Addresses | NYC Department of City Planning, Property Address Directory (PAD), as prepared by [NYC Planning Labs](https://geosearch.planninglabs.nyc/) |
| Borough outlines and the table that sorts vehicle types | CHEKPEDS, from the original Crash Mapper |
| Street map | [OpenFreeMap](https://openfreemap.org/), from [OpenStreetMap](https://www.openstreetmap.org/copyright) data |

**Good to know**

- Crashes from November 2023 on are read again every night, so NYPD's corrections show up. Older ones come from a copy saved on November 19, 2026.
- Some crashes have no location. They count in the citywide numbers, but they are not on the map or in any district.
- The lists of worst intersections are BetaNYC's, made from City data. They are not an official City list.

## How it works

Python scripts download the open data and cut it into small files. The website is a set of plain files on GitHub Pages: your browser loads only the ones your question needs and adds them up. There is no server and no database behind it.

| Part | Tools | Folder |
|---|---|---|
| Data | Python, [uv](https://docs.astral.sh/uv/), [DuckDB](https://duckdb.org) | `pipeline/`, `data/` |
| Site | [SvelteKit](https://svelte.dev), [MapLibre GL](https://maplibre.org), [D3](https://d3js.org) | `site/` |
| Nightly updates and publishing | GitHub Actions, GitHub Pages | `.github/workflows/`, `scripts/` |

[Build notes](docs/build-notes.md) has the details: how each layer is made, how the numbers were checked against the original, and how the site is published.

## Run it on your computer

You need [Node.js](https://nodejs.org), [Python](https://www.python.org), [zstd](https://github.com/facebook/zstd) and the [GitHub CLI](https://cli.github.com), signed in. Start from the newest data this repo keeps:

```bash
git clone https://github.com/BetaNYC/crash-mapper-nyc.git
cd crash-mapper-nyc
bash scripts/data_store.sh restore site/static/data
cd site
npm install
npm run dev
```

To build the data yourself from NYC Open Data, follow [Run it](docs/build-notes.md#run-it) in the build notes.

Run the tests with `npm test` in `site/`.

## History and thanks

Transportation Alternatives started mapping the city's crashes in 2006, and John Krauss carried the work on. In 2017, Chris Henrick and [GreenInfo Network](https://greeninfo.org) built, with CARTO, the version of Crash Mapper that CHEKPEDS ran at crashmapper.org. Version 2.0 is based on their open source code, and most links from the older site still open here.

Earlier versions were made possible by the Lily Auchincloss and Pepsi foundations, the Manhattan Borough President, and the New York City Council.

## How BetaNYC used AI tools

BetaNYC staff rebuilt Crash Mapper with the help of Claude, an AI coding assistant. The site itself uses no AI. [The About page](https://crashmapper.nyc/about/#ai) says more, and BetaNYC has an [AI policy](https://beta.nyc/about/ai-policy).

## License

The code is under the [MIT License](LICENSE), the same as the original [nyc-crash-mapper](https://github.com/GreenInfo-Network/nyc-crash-mapper) (© 2017 Chris Henrick) and [nyc-crash-mapper-chart-view](https://github.com/GreenInfo-Network/nyc-crash-mapper-chart-view) (© 2017 CHEKPEDS). The illegal parking files are modified by BetaNYC from BoardStat's data and carry the same license, the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/).

Crash Mapper is for information only and has no legal bearing. It is not an official City of New York product.
