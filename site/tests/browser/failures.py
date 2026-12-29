"""Block each kind of data file in turn. The site must say what failed, and "Try again" must bring it back.

  uv run --python 3.13 --with playwright python tests/browser/failures.py URL [--browser firefox]
"""
import argparse
import asyncio
import re

from playwright.async_api import async_playwright

NOV = "#/?startDate=2026-11&endDate=2026-11"
LONG = "#/?startDate=2020-01&endDate=2024-12"
# what is blocked: (link, the words that must show, what must be on screen after Try again)
CASES = {
    "**/data/meta.json": ("", r"The crash data did not load", r"3,328 total crashes"),
    "**/packs/*/hurt/m/2026-11.bin": (NOV, r"The crashes for these dates did not load", r"3,328 total crashes"),
    "**/packs/*/none/**": (NOV + "&noInjFat=true&cinj=false&minj=false&pinj=false&cfat=false&mfat=false&pfat=false", r"The crashes for these dates did not load", r"[\d,]+ total crashes"),
    "**/packs/*/index.json": (LONG, r"The crashes for these dates did not load", r"[\d,]{6,} total crashes"),
    "**/packs/*/hurt/y/2022.bin": (LONG, r"The crashes for these dates did not load", r"[\d,]{6,} total crashes"),
    "**/packs/*/hurt/b/**": ("#/?startDate=2013-01&endDate=2024-12&geo=city_council&identifier=22", r"The crashes for these dates did not load", r"[\d,]{5,} total crashes"),
    "**/boundaries/city_council.geojson": (NOV + "&geo=city_council&identifier=22", r"The boundary lines did not load", r"[\d,]+ total crashes"),
    "**/parking/meta.json": (NOV + "&parking=true", r"Illegal parking reports could not load", r"[\d,]+ reports\. Circles"),
    "**/packs/*/parking/**": (NOV + "&parking=true", r"Illegal parking reports could not load", r"[\d,]+ reports\. Circles"),
    "**/packs/*/parkingx/**": (NOV + "&parking=true&zoom=16&lat=40.68&lng=-73.98", r"Illegal parking reports could not load", r"[\d,]+ reports\. Each chip"),
    "**/summons/meta.json": ("#/?startDate=2026-08&endDate=2026-08&summons=true", r"Traffic summonses could not load", r"[\d,]+ summonses\. Circles"),
    "**/packs/*/summons/**": ("#/?startDate=2026-08&endDate=2026-08&summons=true", r"Traffic summonses could not load", r"[\d,]+ summonses\. Circles"),
    "**/context/station_houses.geojson": ("#/?startDate=2026-08&endDate=2026-08&summons=true", r"Station houses could not load", r"nypd station houses"),
    "**/ix_cd.json": (NOV + "&geo=community_board&identifier=306&top=1", r"intersections did not load", r"top \d+ intersections in"),
    "**/packs/*/totals/citywide.json": ("#/?view=trend", r"The chart's data did not load", r"people injured"),
    "**/packs/*/hurt/b/4*.bin": ("#/?view=compare&geo=city_council&primary=City%20Council%2022", r"The chart's data did not load", r"injured"),
    "**/packs/*/rank/borough.json": ("#/?view=rank&geo=borough", r"The chart's data did not load", r"/ 5"),
    "**/ix_borough.json": ("#/?view=rank&geo=borough&primary=Brooklyn", r"This area's list did not load", r"top 20 intersections in brooklyn"),
    "**/ix_all.json": ("#/?view=rank&geo=borough&lngLats=[[-73.995,40.745],[-73.975,40.745],[-73.975,40.765]]", r"This area's list did not load", r"top 20 intersections in area 1"),
    "**/packs/*/hurtx/**": (NOV, r"The CSV did not load", None),
    "**/packs/*/address/**": (NOV, r"address file did not load", r"250 broadway"),
    "**/packs/*/address/*": (NOV + "&address=250+BROADWAY,+Manhattan", r"address file did not load", r"250 broadway\s+manhattan, ny 10007"),  # in the link (#159)
}


async def one(browser, base, block, link, says, then):
    ctx = await browser.new_context(viewport={"width": 1440, "height": 900}, accept_downloads=True)
    page = await ctx.new_page()
    crashes = []
    page.on("pageerror", lambda e: crashes.append(str(e)[:120]))
    await page.route(block, lambda r: r.abort())
    await page.goto(base + link)
    text = "document.querySelector('.app')?.innerText.toLowerCase() ?? ''"

    async def wait(pattern, what, limit=25):
        for _ in range(limit * 5):
            if re.search(pattern.lower(), await page.evaluate(text)):
                return
            await page.wait_for_timeout(200)
        raise AssertionError(f"{what}: no /{pattern}/")

    if "hurtx" in block or "address" in block:
        await wait(r"3,328 total crashes", "the map")
    if "hurtx" in block:
        await page.evaluate("document.querySelectorAll('details.acc').forEach((d) => (d.open = true))")
        await page.get_by_role("button", name=re.compile("^Download Data")).first.click()
    if "address" in block and "address=" not in link:
        await page.get_by_label("Search an address").fill("250 broadway")
    await wait(says, "blocked")
    again = page.get_by_role("button", name="Try again").first
    await again.wait_for(timeout=3000)
    if "did not load" in says and "crashes for" in says and re.search(r"[\d,]+ total crashes", await page.evaluate(text)):
        raise AssertionError("old numbers under new dates")
    await page.unroute(block)
    if then is None:
        async with page.expect_download(timeout=15000):
            await again.click()
    else:
        await again.click()
        await wait(then, "after Try again")
        assert not re.search(says.lower(), await page.evaluate(text)), "the message stayed"
    await ctx.close()
    assert not crashes, crashes


async def main(a):
    async with async_playwright() as p:
        browser = await getattr(p, a.browser).launch(**({"channel": "chromium", "args": ["--use-angle=metal"]} if a.browser == "chromium" else {}))
        gate, bad = asyncio.Semaphore(4), 0

        async def run(block, case):
            async with gate:
                try:
                    await one(browser, a.url, block, *case)
                    print(f"ok      {block}", flush=True)
                    return 0
                except Exception as e:  # noqa: BLE001
                    print(f"FAILED  {block}: {str(e)[:260]}", flush=True)
                    return 1

        bad = sum(await asyncio.gather(*(run(b, c) for b, c in CASES.items() if a.only in b)))
        await browser.close()
        print(f"{a.browser}: {bad} failed")
        raise SystemExit(1 if bad else 0)


if __name__ == "__main__":
    q = argparse.ArgumentParser()
    q.add_argument("url")
    q.add_argument("--browser", default="chromium")
    q.add_argument("--only", default="")
    asyncio.run(main(q.parse_args()))
