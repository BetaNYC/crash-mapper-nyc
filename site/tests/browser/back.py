"""Back and Forward change the page and keep every choice (#148); the map opened from a chart link shows deaths (#149).

  uv run --python 3.13 --with playwright python tests/browser/back.py URL [--browser firefox|webkit] [--channel chrome]
"""
import argparse
import asyncio
import re

from playwright.async_api import async_playwright

MAP = "#/?lat=40.72&lng=-73.96&zoom=12&startDate=2026-05&endDate=2026-06&pfat=false"
CHART = "#/?view=trend&geo=borough&primary=Queens&p1start=2025-10&p1end=2026-09&cinj=true&minj=true&pinj=true&cfat=false&mfat=false&pfat=false"


async def one(browser, url, phone):
    ctx = await browser.new_context(viewport={"width": 390, "height": 844} if phone else {"width": 1280, "height": 800}, has_touch=phone)
    p = await ctx.new_page()
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)[:200]))
    link = lambda: p.evaluate("location.hash")
    steps = lambda: p.evaluate("history.length")

    async def on(view, need=""):
        await p.wait_for_function("([v, need]) => location.hash.includes(need) && (v === 'map' ? !location.hash.includes('view=') && !document.querySelector('.chart-app') && /[\\d,]{3,} total crashes/i.test(document.body.innerText) : location.hash.includes('view=' + v) && document.querySelector('.chart-app'))", arg=[view, need], timeout=30000)
        await p.wait_for_timeout(700)

    async def press(name):
        if phone:
            await p.get_by_label("Menu", exact=True).locator("visible=true").first.click()
        await p.locator("button:not([inert] *)", has_text=re.compile(f"^{name}$")).locator("visible=true").first.click()  # not the map's own menu, behind a chart page

    async def back(view, js="history.back()", same=True):
        await p.evaluate(js)
        await on(view)
        assert await p.evaluate("window.same === 1") == same, f"{js} to {view}: loaded again: {same}"

    await p.goto(url + MAP)
    await on("map")
    await p.evaluate("window.same = 1")
    at_map, n = await link(), await steps()
    await press("Trend")
    await on("trend")
    at_trend = await link()
    assert "p1start=2026-05" in at_trend and "pfat=false" in at_trend, at_trend
    assert await steps() == n + 1
    await press("Rank")
    await on("rank")
    at_rank = await link()
    assert await steps() == n + 2
    await back("trend")
    assert await link() == at_trend
    await back("map")
    assert await link() == at_map
    await back("trend", "history.forward()")
    assert await link() == at_trend
    await back("rank", "history.forward()")
    assert await link() == at_rank
    await back("map", "history.go(-2)")
    assert await link() == at_map

    # a moved map adds no step; a pop-up page closes when Forward goes to another page
    if not phone:
        n = await steps()
        await p.mouse.move(500, 400)
        await p.mouse.wheel(0, -300)
        await p.wait_for_timeout(1500)
        assert await steps() == n and await link() != at_map, "a moved map: same step, new link"
        await press("Share")
        await p.wait_for_selector("dialog[open]")
        await back("trend", "history.forward()")
        assert await p.locator("dialog[open]").count() == 0, "a pop-up page stayed open"
        await back("map")

    # loaded again: the steps from before open from their links
    here = await link()
    await press("Trend")
    await on("trend")
    await p.reload()
    await on("trend")
    await back("map", same=False)
    assert await link() == here, (here, await link())

    # About and back, then back once more
    await press("Trend")
    await on("trend")
    there = await link()
    await p.goto(url + "about/")
    await p.go_back()
    await on("trend")
    assert await link() == there
    await p.go_back()
    await on("map")
    assert await link() == here

    # an edited address still opens what it names; a chart link's switched-off deaths stay on the chart
    await p.evaluate("(h) => { location.hash = h; }", CHART)
    await on("trend", "primary=Queens")
    assert "cfat=false" in await link()
    await press("Map")
    await on("map")
    said = await link()
    assert all(f"{k}fat=true" in said for k in "cmp"), said
    await p.go_back()
    await on("trend", "primary=Queens")
    assert "cfat=false" in await link()
    assert not errors, errors
    print("ok ", "phone" if phone else "computer", flush=True)
    await ctx.close()


async def main(a):
    async with async_playwright() as p:
        browser = await getattr(p, a.browser).launch(**({"channel": a.channel, "args": ["--use-angle=metal"]} if a.browser == "chromium" else {}))
        await asyncio.gather(*(one(browser, a.url, phone) for phone in (False, True)))
        await browser.close()


if __name__ == "__main__":
    q = argparse.ArgumentParser()
    q.add_argument("url")
    q.add_argument("--browser", default="chromium")
    q.add_argument("--channel", default="chromium", help="chrome: the Chrome on this computer")
    asyncio.run(main(q.parse_args()))
