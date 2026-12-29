"""An address in the link (#159): pick one, open its link fresh, and the pin, the address and its area buttons are back,
with the map where the link put it. Another page and back, About and back, change it, clear it, a made-up one, old links.

  uv run --python 3.13 --with playwright python tests/browser/address.py URL AXE_JS SHOTS_DIR [--browser firefox]
  AXE_JS: axe.min.js from axe-core 4.x
"""
import argparse
import asyncio
import pathlib
import re
import traceback
from urllib.parse import parse_qs

from playwright.async_api import async_playwright

SIZES = [(360, 740, True), (1280, 720, False), (1366, 768, True)]
NOV, PLACE = "startDate=2026-08&endDate=2026-08", "lat=40.75000&lng=-73.98000&zoom=12.5"
SHOWN = ["250 BROADWAY", "Borough Manhattan", "Community Board 101", "City Council District 1"]
OLD = {  # crashmapper.org, vis.crashmapper.org, and this site's from before: what each still says
    "#/?lat=40.7&lng=-73.95&zoom=12&startDate=2017-03&endDate=2017-05&geo=community_board&identifier=306&noInjFat=false": {"geo": "community_board", "identifier": "306", "startDate": "2017-03"},
    "?view=trend&geo=borough&primary=Queens&p1start=2015-01&p1end=2017-12": {"view": "trend", "geo": "borough", "primary": "Queens", "p1start": "2015-01"},
    f"#/?{PLACE}&{NOV}&geo=city_council&identifier=1": {"geo": "city_council", "identifier": "1", "startDate": "2026-08"},
}


async def one(browser, a, w, h, touch):
    ctx = await browser.new_context(viewport={"width": w, "height": h}, has_touch=touch)
    errors, asked, phone = [], [], w < 768
    ctx.on("request", lambda r: asked.append(r.url + (r.post_data or "")))
    press = lambda x: x.tap() if touch else x.click()

    async def page(link):
        p = await ctx.new_page()
        p.set_default_timeout(15000)
        p.on("pageerror", lambda e: errors.append(str(e)[:150]))
        await p.goto(a.url + link)
        return p

    async def ready(p):
        await p.wait_for_function("() => /[\\d,]{3,} total crashes/i.test(document.body.innerText)", timeout=20000)
        await p.wait_for_selector(".maplibregl-canvas")
        await p.wait_for_function("() => location.hash.includes('vcar=')", timeout=20000)

    async def panel(p):  # a phone's Map Options is a sheet
        if phone and not await p.locator("#addr").count():
            await press(p.get_by_role("button", name=re.compile("Map Options")))

    async def close(p):
        if phone and await p.locator("#addr").count():
            await p.locator(".scrim").evaluate("(e) => e.click()")

    said = lambda p: parse_qs(p.url.split("#/?")[1])
    pins = lambda p: p.locator(".maplibregl-marker").count()
    chips = lambda p: p.locator(".result .addr, .result .chip").evaluate_all("(all) => all.map((e) => e.classList.contains('addr') ? e.textContent.trim() : `${e.querySelector('small').textContent} ${e.lastChild.textContent}`)")

    async def find(p, text, name):
        await panel(p)
        await p.locator("#addr").fill(text)
        await press(p.locator("#addr-results button", has_text=name).first)

    async def shows(p, what):
        await p.wait_for_selector(".maplibregl-marker", timeout=20000)
        await panel(p)
        assert await chips(p) == SHOWN, f"{what}: {await chips(p)}"
        assert await p.locator("#addr").input_value() == "250 BROADWAY, Manhattan", what
        assert await pins(p) == 1 and said(p)["address"] == ["250 BROADWAY, Manhattan"], f"{what}: {p.url}"

    async def nothing(p, what):
        await panel(p)
        assert not await chips(p) and not await pins(p) and "address" not in said(p) and not await p.locator("#addr").input_value(), f"{what}: {p.url}"

    p = await page(f"#/?{PLACE}&{NOV}")
    await ready(p)
    await nothing(p, "at first")
    await find(p, "250 broadway", "Manhattan")
    await p.wait_for_function("() => /zoom=15(&|$)/.test(location.hash)", timeout=15000)
    await shows(p, "picked")
    link = await p.evaluate("location.hash")

    new = await page(link)  # the link, opened by someone else
    await ready(new)
    await shows(new, "the link, opened")
    await new.wait_for_timeout(1500)
    assert await new.evaluate("location.hash") == link, "the link changed by itself"
    await new.evaluate(a.axe_js)
    found = await new.evaluate("axe.run(document, { resultTypes: ['violations'] }).then((r) => r.violations.filter((v) => ['serious', 'critical'].includes(v.impact)).map((v) => `${v.id}: ${v.nodes[0].target}`))")
    assert not found, found
    await new.screenshot(path=f"{a.shots}/address-panel-{w}x{h}.png")
    await close(new)
    await new.screenshot(path=f"{a.shots}/address-map-{w}x{h}.png")

    moved = await page(link.replace(re.search(r"lat=.*?zoom=[\d.]+", link)[0], PLACE))  # a map moved away from the pin
    await ready(moved)
    await shows(moved, "moved away")
    await moved.wait_for_timeout(1500)
    assert PLACE in moved.url, f"the map did not stay where the link put it: {moved.url}"

    async def menu(p, name):
        await close(p)
        if phone:
            await press(p.get_by_label("Menu", exact=True).first)
        await press(p.locator(":is(a, button):visible").filter(has_text=re.compile(f"^\\s*{name}\\s*$")).last)  # the last: a chart page is over the map's own menu

    await menu(moved, "Trend")  # a chart page and back
    await moved.wait_for_selector(".chart-app")
    assert "address=" not in moved.url, "a chart page's link has no address"
    await menu(moved, "Map")
    await moved.wait_for_selector(".chart-app", state="detached")
    await shows(moved, "a chart page and back")
    assert PLACE in moved.url, moved.url
    await close(moved)
    if phone:  # About and back
        await press(moved.get_by_label("Menu", exact=True).first)
    elif not await moved.locator('a[href*="/about/"]:visible').count():
        await press(moved.get_by_role("button", name=re.compile("^About")))
    await press(moved.locator('a[href*="/about/"]:visible').first)
    await moved.wait_for_url("**/about/**")
    await moved.go_back()
    await ready(moved)
    await shows(moved, "About and back")

    await find(new, "37-12 35 avenue", "37-12 35 AVENUE")  # another one
    await new.wait_for_function("() => new URLSearchParams(location.hash.slice(3)).get('address') === '37-12 35 AVENUE, Queens'")
    assert await pins(new) == 1
    await panel(new)
    await press(new.get_by_label("Clear address"))
    await nothing(new, "cleared")

    for made_up in ("250 BROADWAY, Queens", "999999 BROADWAY, Manhattan", "Home <b>sweet</b> home", "250 BROADW, Manhattan"):
        x = await page(f"#/?{PLACE}&{NOV}&address={made_up}")
        await ready(x)
        await x.wait_for_function("() => !location.hash.includes('address=')", timeout=15000)
        await nothing(x, made_up)
        assert PLACE in x.url and not await x.locator("text=did not load").count(), made_up
        await x.close()
    for old, says in OLD.items():
        x = await page(old)
        await x.wait_for_function("() => location.hash.includes('vcar=')", timeout=20000)
        assert {k: said(x).get(k) for k in says} == {k: [v] for k, v in says.items()}, x.url
        assert "address=" not in x.url and not await pins(x), old
        await x.close()
    told = [u for u in asked if re.search("250.{0,3}broadway|35.{0,3}avenue|address=", u, re.I)]
    assert not told, f"a server was told the address: {told[:3]}"
    assert not errors, errors
    print(f"ok  {w}x{h}{' touch' if touch else ''}", flush=True)
    await ctx.close()


async def main(a):
    a.axe_js = pathlib.Path(a.axe).read_text()
    pathlib.Path(a.shots).mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        browser = await getattr(p, a.browser).launch(**({"channel": "chromium", "args": ["--use-angle=metal"]} if a.browser == "chromium" else {}))
        done = await asyncio.gather(*[one(browser, a, *size) for size in SIZES], return_exceptions=True)
        await browser.close()
    for size, e in zip(SIZES, done):
        if e:
            at = [f.lineno for f in traceback.extract_tb(e.__traceback__) if f.filename == __file__]
            print(f"BAD {size}, line {at}: {type(e).__name__} {str(e)[:500]}")
    raise SystemExit(any(done))


if __name__ == "__main__":
    q = argparse.ArgumentParser()
    q.add_argument("url")
    q.add_argument("axe")
    q.add_argument("shots")
    q.add_argument("--browser", default="chromium")
    asyncio.run(main(q.parse_args()))
