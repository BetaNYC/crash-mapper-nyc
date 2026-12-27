"""The first publish of 2.0 over 1.0 (#152): someone comes back with 1.0's page still in the browser. It must work.
Gives the browser 1.0's index.html, and takes everything else from the new site: 1.0's scripts, its DuckDB and its data.

  uv run --python 3.13 --with playwright python tests/browser/old_page.py URL OLD_INDEX_HTML [--browser firefox] [--scripts-too]

URL is a site made like deploy.yml makes it (the build, and `tar xzf site.tar.gz -C build ./_app/immutable` over it).
--scripts-too: the browser kept 1.0's scripts as well (OLD_INDEX_HTML's folder has them), and only DuckDB and the data are asked for.
"""
import argparse
import asyncio
import pathlib
import re

from playwright.async_api import async_playwright

NOV = "#/?startDate=2026-11&endDate=2026-11"
CASES = {  # what 1.0 asks the site for: (link, what must be on screen)
    "the map": (NOV, r"3,328 total crashes"),
    "an area, years of it": ("#/?startDate=2025-01&endDate=2026-11&geo=city_council&identifier=22", r"[\d,]{5,} total crashes"),
    "parking": (NOV + "&parking=true", r"[\d,]+ reports\. circles"),
    "summonses": ("#/?startDate=2026-08&endDate=2026-08&summons=true", r"[\d,]+ summonses\. circles"),
    "Trend": ("#/?view=trend", r"people injured"),
    "Compare, a drawn area": ("#/?view=compare&lngLats=[[-73.995,40.745],[-73.975,40.745],[-73.975,40.765]]", r"[\d,]+ injured"),
    "Rank, intersections": ("#/?view=rank&geo=borough&primary=Brooklyn", r"top 20 intersections in brooklyn"),
    "an address": (NOV, r"250 broadway"),
}


async def one(browser, a, link, says, name):
    ctx = await browser.new_context(viewport={"width": 1440, "height": 900})
    page, bad = await ctx.new_page(), []
    page.on("pageerror", lambda e: bad.append(str(e)[:120]))
    page.on("response", lambda r: r.status >= 400 and r.url.startswith(a.url) and bad.append(f"{r.status} {r.url[len(a.url):]}"))
    old = pathlib.Path(a.old)
    await page.route(lambda u: u.split("#")[0] == a.url, lambda r: r.fulfill(path=old, content_type="text/html"))
    if a.scripts_too:
        await page.route("**/_app/immutable/**/*.js", lambda r: r.fulfill(path=old.parent / r.request.url[len(a.url):], content_type="text/javascript"))
    await page.goto(a.url + link)

    async def wait(says):
        text = ""
        for _ in range(200):
            text = await page.evaluate("(document.querySelector('.app')?.innerText ?? '').toLowerCase()")
            if re.search(says, text) or bad:
                break
            await page.wait_for_timeout(200)
        assert re.search(says, text), f"no /{says}/; it says: {' '.join(text.split())[-90:]!r}; {bad[:3]}"

    if name == "an address":  # 1.0 looks for the address file in the wrong place until the map is up
        await wait(r"3,328 total crashes")
        await page.get_by_label("Search an address").fill("250 broadway")
    await wait(says)
    await ctx.close()
    assert not bad, bad[:3]


async def main(a):
    async with async_playwright() as p:
        browser = await getattr(p, a.browser).launch(**({"channel": "chromium", "args": ["--use-angle=metal"]} if a.browser == "chromium" else {}))
        gate = asyncio.Semaphore(3)  # 1.0 is heavy

        async def run(name, case):
            async with gate:
                try:
                    await one(browser, a, *case, name)
                    print(f"ok      {name}", flush=True)
                    return 0
                except Exception as e:  # noqa: BLE001
                    print(f"FAILED  {name}: {str(e)[:330]}", flush=True)
                    return 1

        bad = sum(await asyncio.gather(*(run(n, c) for n, c in CASES.items())))
        await browser.close()
        print(f"{a.browser}: {bad} failed")
        raise SystemExit(1 if bad else 0)


if __name__ == "__main__":
    q = argparse.ArgumentParser()
    q.add_argument("url")
    q.add_argument("old")
    q.add_argument("--browser", default="chromium")
    q.add_argument("--scripts-too", action="store_true")
    asyncio.run(main(q.parse_args()))
