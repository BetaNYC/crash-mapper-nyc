"""Compare (#156): from the map to two drawn areas side by side, then to two time periods and back, by tap, click and key.
An old link still shows two time periods. axe on both views.

  uv run --python 3.13 --with playwright python tests/browser/compare.py URL AXE_JS SHOTS_DIR [--browser firefox]
  AXE_JS: axe.min.js from axe-core 4.x
"""
import argparse
import asyncio
import pathlib
import re

from playwright.async_api import async_playwright

SIZES = [(360, 740, True), (1280, 720, True), (1280, 720, False), (1366, 768, True)]
TWO, TIMES = "Two areas, same dates", "Two time periods"
OLD = "#/?view=compare&geo=community_board&primary=Brooklyn,%20Community%20Board%20306&p1start=2025-10&p1end=2026-09&p2start=2024-10&p2end=2025-09"


async def one(browser, a, w, h, touch):
    ctx = await browser.new_context(viewport={"width": w, "height": h}, has_touch=touch)
    p = await ctx.new_page()
    errors, phone = [], w < 768
    p.on("pageerror", lambda e: errors.append(str(e)[:150]))
    press = lambda x: x.tap() if touch else x.click()
    button = lambda name: p.get_by_role("button", name=name, exact=True)
    text = lambda: p.locator(".compare").inner_text()
    dates = lambda: p.locator(".timeline [role=slider]").evaluate_all("(all) => all.map((e) => e.getAttribute('aria-label'))")

    async def fine(what):
        await p.evaluate(a.axe_js)
        found = await p.evaluate("axe.run(document, { resultTypes: ['violations'] }).then((r) => r.violations.filter((v) => ['serious', 'critical'].includes(v.impact)).map((v) => `${v.id}: ${v.nodes[0].target}`))")
        assert not found, f"{what}: {found}"
        assert await p.evaluate("document.documentElement.scrollWidth - innerWidth") <= 0, f"{what}: too wide"
        await p.screenshot(path=f"{a.shots}/compare-{what}-{w}x{h}{'-touch' if touch else ''}.png")

    async def draw(x, y):
        await p.wait_for_function("() => !document.querySelector('.chart-app')")
        await p.wait_for_timeout(1500)
        for dx, dy in ((0, 0), (.2, 0), (.2, .15), (0, .15), (0, 0)):
            at = w * (x + dx), h * (y + dy)
            await (p.touchscreen.tap(*at) if touch else p.mouse.click(*at))
            await p.wait_for_timeout(400)
        await p.wait_for_selector(".compare", timeout=30000)

    await p.goto(a.url + "#/?lat=40.72&lng=-73.96&zoom=12&startDate=2026-01&endDate=2026-09")
    await p.wait_for_function("() => /[\\d,]{3,} total crashes/i.test(document.body.innerText)", timeout=30000)
    if phone:
        await press(p.get_by_label("Menu", exact=True).first)
    await press(p.get_by_text("Compare", exact=True).first)
    await p.wait_for_selector(".compare", timeout=30000)
    assert await button(TWO).get_attribute("aria-pressed") == "true", "Compare does not open on two areas"
    assert await dates() == ["Dates"], await dates()
    assert "Add the first area" in await text()
    await fine("start")
    await press(p.locator(".empty button"))
    await draw(.15, .25)
    assert "Area 1" in await text() and "Add a second area" in await text(), await text()
    await press(p.locator(".empty button"))
    await draw(.4, .45)
    said = await text()
    assert "Area 1" in said and "Area 2" in said and "Add a" not in said and "Citywide" not in said and "Period" not in said, said
    one_, two = [await p.locator(".compare .title").nth(i).bounding_box() for i in (0, 1)]
    assert one_["y"] == two["y"] and one_["x"] < two["x"], "the two areas are not side by side"
    await fine("two areas")
    link = await p.evaluate("location.hash")
    assert "compare=areas" in link and "lngLats2" in link, link

    await button(TWO).focus()  # the other choice, by keyboard
    await p.keyboard.press("Tab")
    await p.keyboard.press("Enter")
    assert await button(TIMES).get_attribute("aria-pressed") == "true"
    assert await dates() == ["Period B", "Period A"], await dates()
    said = await text()
    assert re.search("period a", said, re.I) and re.search("period b", said, re.I) and "Citywide" in said and "Area 2" in said, said
    assert "compare=periods" in await p.evaluate("location.hash")
    await fine("two periods")
    await press(button(TWO))
    assert await p.evaluate("location.hash") == link, "back to two areas: not the same link"

    new = await ctx.new_page()  # the link, opened by someone else
    await new.goto(a.url + link)
    await new.wait_for_selector(".compare .title", timeout=30000)
    assert await new.locator(".compare .title").all_inner_texts() == ["Area 1", "Area 2"]
    await new.goto("about:blank")
    await new.goto(a.url + OLD)
    await new.wait_for_selector(".compare .title", timeout=30000)
    assert await new.locator(".compare .title").all_inner_texts() == ["Citywide", "Brooklyn 6 (BK06)"], "an old link changed"
    # a long name without a space stays over its own numbers
    await new.goto("about:blank")
    await new.goto(a.url + link.replace("area1=", "x=").replace("area2=", "y=") + "&area1=Home&area2=" + "W" * 40)
    await new.wait_for_selector(".compare .title", timeout=30000)
    assert await new.evaluate("(() => { const e = document.querySelector('.compare'); return e.scrollWidth - e.clientWidth; })()") <= 0, "a long name makes Compare scroll sideways"
    tops = await new.locator(".compare .sums").evaluate_all("(all) => all.map((e) => Math.round(e.getBoundingClientRect().top))")
    assert tops[0] == tops[1], f"the totals are not on one line: {tops}"
    # About, opened by itself: its menu goes to two areas too
    fresh = await (await browser.new_context(viewport={"width": 1280, "height": 720})).new_page()
    await fresh.goto(a.url + "about/")
    await fresh.get_by_role("link", name="Compare", exact=True).first.click()
    await fresh.wait_for_selector(".compare .empty", timeout=30000)
    await fresh.context.close()
    assert not errors, errors
    print(f"ok  {w}x{h}{' touch' if touch else ''}", flush=True)
    await ctx.close()


async def main(a):
    a.axe_js = pathlib.Path(a.axe).read_text()
    pathlib.Path(a.shots).mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        browser = await getattr(p, a.browser).launch(**({"channel": "chromium", "args": ["--use-angle=metal"]} if a.browser == "chromium" else {}))
        for size in SIZES:
            await one(browser, a, *size)
        await browser.close()


if __name__ == "__main__":
    q = argparse.ArgumentParser()
    q.add_argument("url")
    q.add_argument("axe")
    q.add_argument("shots")
    q.add_argument("--browser", default="chromium")
    asyncio.run(main(q.parse_args()))
