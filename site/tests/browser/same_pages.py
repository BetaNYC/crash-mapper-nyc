"""Old links on two builds of the site, side by side: the same words, the same charts, the same link,
the same CSV bytes, no errors. Two things in the link changed on purpose (2026-12-27): the zoom keeps two decimals, and a link
that names no place opens on the whole city. Run by hand with a saved site and a new build (not part of npm test).

  uv run --python 3.13 --with playwright python tests/browser/same_pages.py OLD_URL NEW_URL [--shots DIR] [--only WORD]
  e.g. http://127.0.0.1:5300/crash-mapper-nyc/ http://127.0.0.1:5301/crash-mapper-nyc/
"""
import argparse
import asyncio
import hashlib
import pathlib
import re

from playwright.async_api import async_playwright

ON = "cinj=true&minj=true&pinj=true&cfat=true&mfat=true&pfat=true"
RING = "[[-73.995,40.745],[-73.975,40.745],[-73.975,40.765],[-73.995,40.765]]"
RING2 = "[[-73.96,40.68],[-73.93,40.68],[-73.94,40.70]]"
# name: (link, things to do)
CASES = {
    "open": ("", ["csv"]),
    "crashmapper.org": (f"#/?lat=40.7&lng=-73.95&zoom=12&startDate=2017-03&endDate=2017-05&geo=community_board&identifier=306&noInjFat=false&{ON}", ["csv"]),
    "vis.crashmapper.org": ("?view=trend&geo=city_council&primary=City%20Council%2022&p1start=2015-01&p1end=2017-12&trendAggMonths=3", []),
    "borough and number id": ("#/?startDate=2026-08&endDate=2026-08&geo=community_board&identifier=Manhattan,%20101", []),
    "drawn": (f"#/?startDate=2026-10&endDate=2026-10&geo=custom&lngLats={RING}", ["csv"]),
    "two drawn, named": (f"#/?startDate=2025-02&endDate=2026-10&geo=custom&lngLats={RING}&lngLats2={RING2}&area1=Midtown&area2=Bed-Stuy", ["csv"]),
    "layers, tilted and turned": ("#/?lat=40.75&lng=-73.99&zoom=15&startDate=2026-08&endDate=2026-09&parking=true&summons=true&pitch=45&bearing=20", []),
    "disks": ("#/?lat=40.75&lng=-73.99&zoom=15&startDate=2026-06&endDate=2026-09&inj=1", []),
    "disks, old key": ("#/?lat=40.75&lng=-73.99&zoom=11&startDate=2026-06&endDate=2026-09&inj=1&injc=1&sh=1", []),
    "board top 50": ("#/?startDate=2026-11&endDate=2026-11&geo=community_board&identifier=306&top=1", []),
    "full screen": ("#/?startDate=2026-11&endDate=2026-11&full=true", []),
    "stats folded": ("#/?startDate=2026-11&endDate=2026-11&hide=stats,options", []),
    "intersection": ("#/?startDate=2024-01&endDate=2026-10&geo=intersection&identifier=BRONX,%20{IX}", ["csv"]),
    "borough, ten years": ("#/?startDate=2014-04&endDate=2024-06&geo=borough&identifier=Queens", []),
    "council, all years": ("#/?startDate=2012-07&endDate=2026-12&geo=city_council&identifier=22", ["csv"]),
    "no injury": ("#/?startDate=2026-02&endDate=2026-03&noInjFat=true&cinj=false&minj=false&pinj=false&cfat=false&mfat=false&pfat=false", ["csv"]),
    "deaths only": ("#/?startDate=2025-01&endDate=2025-12&cinj=false&minj=false&pinj=false&cfat=true&mfat=true&pfat=true", ["csv"]),
    "bikes only": ("#/?startDate=2026-01&endDate=2026-10&vcar=false&vtruck=false&vmotorcycle=false&vbicycle=true&vsuv=false&vbusvan=false&vscooter=false&vother=false", []),
    "tag before the hash": ("?utm_source=news#/?startDate=2026-10&endDate=2026-10&geo=senate&identifier=27", []),
    "dates out of range": ("#/?startDate=2001-01&endDate=2012-08", []),
    "parking, a board": ("#/?startDate=2026-01&endDate=2026-10&geo=community_board&identifier=306&parking=true&zoom=14&lat=40.675&lng=-73.99", []),
    "summonses, zoomed out": ("#/?startDate=2026-09&endDate=2026-09&summons=true", []),
    "trend": ("#/?view=trend", []),
    "trend, drawn": (f"#/?view=trend&geo=city_council&primary=City%20Council%203&lngLats={RING}&reference=manhattan", []),
    "compare, old board name": ("#/?view=compare&geo=community_board&primary=Bronx,%20Community%20Board%20401&secondary=Brooklyn,%20Community%20Board%20306", []),
    "vehicle": ("#/?view=vehicle&geo=nypd_precinct&primary=Brooklyn,%20NYPD%20Precinct%2078&p1start=2025-01&p1end=2025-12&p2start=2024-01&p2end=2024-12&cfat=true&mfat=true&pfat=true&cinj=true&minj=true&pinj=true", []),
    "vehicle, trucks": ("#/?view=vehicle&geo=neighborhood&vcar=false&vtruck=true&vmotorcycle=false&vbicycle=false&vsuv=false&vbusvan=false&vscooter=false&vother=false", []),
    "rank": ("#/?view=rank&geo=neighborhood", []),
    "rank, picked": ("#/?view=rank&geo=city_council&primary=City%20Council%2022", []),
    "rank, intersections": ("#/?view=rank&geo=intersection", []),
    "map to chart and back": ("#/?startDate=2026-09&endDate=2026-10&geo=city_council&identifier=22", ["Compare", "Map"]),
    "chart to map": ("#/?view=trend&geo=borough&primary=Brooklyn&reference=brooklyn", ["Map"]),
}
WORDS = r"""() => {
  // on a chart page, the chart page: the map behind it does not load any more
  const lines = (document.querySelector('.chart-app') ?? document.querySelector('.app')).innerText.split('\n').map((x) => x.trim()).filter((x) => x && !/ms in your browser|OpenFreeMap|MapLibre/.test(x));
  const charts = [...document.querySelectorAll('.chart-app svg path, .chart-app svg circle, .chart-app svg rect')].map((e) => (e.getAttribute('d') ?? '') + e.getAttribute('height') + e.getAttribute('y') + e.getAttribute('fill'));
  return { lines: lines.sort(), charts: charts.join(';'), n: charts.length, dots: null };
}"""


def same_link(link, named=True):
    """A link for comparing: the zoom in whole numbers, as the old build wrote it; without the place when nothing named one."""
    if not named:
        return re.sub(r"(lat|lng|zoom)=[^&]*&", "", link)
    return re.sub(r"zoom=([\d.]+)", lambda z: f"zoom={int(float(z[1]) + 0.5)}", link)


async def settle(page, limit=60):
    """Wait until nothing says Loading and the words stand still for a second."""
    last, still = "", 0
    for _ in range(limit * 4):
        t = await page.evaluate("document.querySelector('.app')?.innerText.replace(/\\d+ ms in your browser/, '') ?? ''")
        ready = t and not re.search(r"Loading|Getting", t) and (await page.evaluate("/geo=/.test(location.hash)"))
        still = still + 1 if ready and t == last else 0
        last = t
        if still >= 5:
            return
        await page.wait_for_timeout(250)


async def one(browser, base, name, link, todo, shots, tag):
    ctx = await browser.new_context(viewport={"width": 1440, "height": 900}, accept_downloads=True)
    page = await ctx.new_page()
    errors, files = [], []
    page.on("pageerror", lambda e: errors.append(str(e)[:160]))
    await page.goto(base + link)
    await settle(page)
    for t in todo:
        if t == "csv":
            await page.evaluate("document.querySelectorAll('details.acc').forEach((d) => (d.open = true))")
            async with page.expect_download(timeout=60000) as d:
                await page.get_by_role("button", name=re.compile("^Download Data")).first.click()
            raw = pathlib.Path(await (await d.value).path()).read_bytes()
            lines = raw.split(b"\n")
            files.append((d_name := (await d.value).suggested_filename, len(lines), hashlib.md5(raw).hexdigest()[:10], hashlib.md5(b"\n".join(sorted(lines))).hexdigest()[:10]))
        else:
            await page.evaluate("(t) => [...document.querySelectorAll('.menu button')].find((b) => b.innerText.trim().toLowerCase() === t.toLowerCase()).click()", t)
            await page.wait_for_timeout(300)
            await settle(page)
    out = {**await page.evaluate(WORDS), "files": files, "errors": errors, "link": await page.evaluate("location.search + location.hash")}
    if shots:
        await page.screenshot(path=f"{shots}/{re.sub('[^a-z0-9]+', '-', name)}-{tag}.png")
    await ctx.close()
    return out


async def main(a):
    if a.shots:
        pathlib.Path(a.shots).mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        browser = await getattr(p, a.browser).launch(**({"channel": "chromium", "args": ["--use-angle=metal"]} if a.browser == "chromium" else {}))
        page = await browser.new_page()
        await page.goto(a.old)
        ix = await page.evaluate("fetch('data/boundaries/intersection.geojson').then((r) => r.json()).then((d) => d.features.map((f) => f.properties.identifier).find((i) => i.startsWith('BRONX')).slice(7))")
        await page.close()
        gate, bad = asyncio.Semaphore(4), []

        async def pair(name, link, todo):
            link = link.replace("{IX}", ix.replace("&", "%26").replace("|", "%7C").replace(" ", "%20"))
            async with gate:
                try:
                    old, new = await asyncio.gather(one(browser, a.old, name, link, todo, a.shots, "old"), one(browser, a.new, name, link, todo, a.shots, "new"))
                except Exception as e:  # noqa: BLE001
                    bad.append(name)
                    return print(f"STOPPED {name}: {str(e)[:300]}", flush=True)
            says, named = [], "lat=" in link or "identifier=" in link
            old["link"], new["link"] = same_link(old["link"], named), same_link(new["link"], named)
            if old["lines"] != new["lines"]:
                gone, came = [x for x in old["lines"] if x not in new["lines"]], [x for x in new["lines"] if x not in old["lines"]]
                says.append(f"words: only old {gone[:6]}, only new {came[:6]}, lines {len(old['lines'])} {len(new['lines'])}")
            says += [f"{k}: {str(old[k])[:260]}  /  {str(new[k])[:260]}" for k in ("charts", "link", "files", "errors") if old[k] != new[k]]
            if says:
                bad.append(name)
            total = next((x for x in new["lines"] if "Total Crashes" in x or "TOTAL CRASHES" in x), "")
            print(f"{'DIFFERENT' if says else 'same'}  {name}: {total} {new['n']} marks {new['files']}" + "".join(f"\n    {s}" for s in says), flush=True)

        await asyncio.gather(*(pair(n, *v) for n, v in CASES.items() if a.only in n))
        await browser.close()
        print(f"{len(bad)} of {len([n for n in CASES if a.only in n])} differ")


if __name__ == "__main__":
    q = argparse.ArgumentParser()
    q.add_argument("old")
    q.add_argument("new")
    q.add_argument("--shots")
    q.add_argument("--only", default="")
    q.add_argument("--browser", default="chromium")
    asyncio.run(main(q.parse_args()))
