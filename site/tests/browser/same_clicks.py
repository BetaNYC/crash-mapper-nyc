"""The same clicks on two builds, step by step: after each one, the same words and the same link.
Run by hand, like same_pages.py.

  uv run --python 3.13 --with playwright python tests/browser/same_clicks.py OLD_URL NEW_URL [--browser firefox]
"""
import argparse
import asyncio
import re

from playwright.async_api import async_playwright

from same_pages import same_link, settle

WORDS = r"""() => { const where = () => { const e = document.activeElement; return e === document.body ? 'focus: none' : `focus: ${e.tagName} ${(e.getAttribute('aria-label') ?? e.textContent ?? '').trim().slice(0, 40)}`; }; const root = document.querySelector('.chart-app') ?? document.querySelector('.app');
  return [...root.innerText.split('\n'), ...[...document.querySelectorAll('dialog')].flatMap((d) => d.innerText.split('\n'))].map((x) => x.trim()).filter((x) => x && !/ms in your browser|OpenFreeMap|MapLibre/.test(x)).sort().concat(where()); }"""
PRESS = "(w) => { const b = { x: null, all: [...document.querySelectorAll('button, summary')].filter((e) => e.textContent.trim().toLowerCase() === w.toLowerCase()) }; b.all.sort((e, f) => (f.getAttribute('role') === 'switch') - (e.getAttribute('role') === 'switch')); b.x = b.all.find((e) => e.offsetParent) ?? b.all[0]; if (!b.x) throw new Error('no button ' + w); b.x.click(); }"
START = "#/?lat=40.72&lng=-73.99&zoom=14&startDate=2026-08&endDate=2026-09"


def press(w):
    return (f"press {w}", lambda p: p.evaluate(PRESS, w))


def at(x, y, what=""):
    async def go(p):
        size = p.viewport_size
        await p.mouse.click(size["width"] * x, size["height"] * y)
    return (f"click the map at {x}, {y} {what}", go)


def key(k):
    return (f"key {k}", lambda p: p.keyboard.press(k))


def select(label, v):
    return (f"{label} {v}", lambda p: p.locator("label", has_text=label).locator("select").select_option(v))


async def dot(p):
    """Click the first crash dot found on a coarse walk over the map, the same walk on both sites."""
    size = p.viewport_size
    for y in range(int(size["height"] * 0.25), int(size["height"] * 0.6), 7):
        for x in range(int(size["width"] * 0.3), int(size["width"] * 0.6), 7):
            await p.mouse.move(x, y)
            if await p.evaluate("document.querySelector('.maplibregl-canvas').style.cursor") == "pointer":
                return await p.mouse.click(x, y)
    raise AssertionError("no dot found")


async def draw(p):
    size = p.viewport_size
    for x, y in ((0.35, 0.3), (0.6, 0.32), (0.58, 0.55), (0.35, 0.3)):
        await p.mouse.click(size["width"] * x, size["height"] * y)
        await p.wait_for_timeout(350)


DESKTOP = {
    "dots and areas": [("a dot", dot), press("Community Board"), at(.4, .4, "picks a board"), at(.4, .4), press("Top intersections"), press("City Council District"), at(.35, .5), press("Citywide")],
    "layers": [press("Illegal parking (311)"), press("Traffic summonses (NYPD)"), press("Show as disks"), press("3D"), at(.4, .45), press("3D"), press("Bike types only"), press("Illegal parking (311)"), press("Traffic summonses (NYPD)")],
    "filters": [select("Start Month", "3"), select("End Year", "2025"), press("motorist injury"), press("No Injury / Fatality"), press("Truck"), press("Bus-Van")],
    "drawing": [press("Custom"), ("draw", draw), press("Trend"), press("Map"), press("Remove")],
    "panels and pages": [press("Hide stats ▾"), press("Show stats ▴"), press("⤢"), key("Escape"), press("Vehicle"), press("Rank"), press("Name"), press("Map"), press("Share")],
}
KEYS = {
    "keyboard, map": [*[key("Tab")] * 14, key("Enter"), *[key("Tab")] * 9, ("to the address box", lambda p: p.locator("#addr").focus()), ("type a street", lambda p: p.keyboard.type("250 broadw")), key("ArrowDown"), key("Enter")],
    "keyboard, area box": [press("City Council District"), ("to the box", lambda p: p.locator("input[id^='area-combo-']").first.focus()), ("type 22", lambda p: p.keyboard.type("22")), key("ArrowDown"), key("Enter"), key("Escape")],
    "keyboard, dialog": [("to Share", lambda p: p.get_by_role("button", name="Share").first.focus()), key("Enter"), key("Tab"), key("Escape")],
}
PHONE = {
    "keyboard, sheet": [("to Map Options", lambda p: p.locator("button.fab").focus()), key("Enter"), key("Tab"), key("Tab"), key("Escape")],
    "sheet": [press("⚲ Map Options"), press("Filter by Boundary"), press("NYPD Precinct"), press("Filter by Crash Type"), press("pedestrian fatality"), press("✕")],
    "cards": [("a dot", dot), press("✕"), press("▾"), press("Show stats ▴"), press("⤢"), press("⤡"), press("3D")],
    "menu": [press("☰"), press("Compare"), press("⚲ Chart Options"), press("✕"), press("☰"), press("Map"), press("☰"), press("Help")],
}


async def main(a):
    async with async_playwright() as p:
        browser = await getattr(p, a.browser).launch(**({"channel": "chromium", "args": ["--use-angle=metal"]} if a.browser == "chromium" else {}))
        gate = asyncio.Semaphore(4)
        bad = []

        async def trip(name, steps, phone):
            async with gate:
                pages, errors = [], [[], []]
                for i, base in enumerate((a.old, a.new)):
                    ctx = await browser.new_context(viewport={"width": 390, "height": 844} if phone else {"width": 1440, "height": 900}, has_touch=phone)
                    pages.append(await ctx.new_page())
                    pages[i].on("pageerror", lambda e, i=i: errors[i].append(str(e)[:120]))
                    await pages[i].goto(base + START)
                await asyncio.gather(*(settle(q) for q in pages))
                await asyncio.sleep(2)
                out, idle, last = [], [], None
                for what, do in steps:
                    try:
                        done = await asyncio.gather(*(do(q) for q in pages), return_exceptions=True)
                        await asyncio.sleep(0.8)
                        await asyncio.gather(*(settle(q, 20) for q in pages))
                        old, new = [await q.evaluate(WORDS) for q in pages]
                        links = [re.sub(r"(lat|lng)=(-?\d+\.\d{3})\d*", r"\1=\2", same_link(await q.evaluate("location.hash"))) for q in pages]
                        if last == (new, links[1]):
                            idle.append(what)
                        last = (new, links[1])
                        fail = [str(d)[:120] for d in done if isinstance(d, Exception)]
                        if fail or old != new or links[0] != links[1]:
                            out.append(f"{what}: {fail or ''} only old {[x for x in old if x not in new][:5]} only new {[x for x in new if x not in old][:5]}" + ("" if links[0] == links[1] else f"\n        {links[0]}\n        {links[1]}"))
                            if len(fail) == 1:
                                break
                    except Exception as e:  # noqa: BLE001
                        out.append(f"{what}: stopped, {str(e)[:200]}")
                        break
                if errors[0] != errors[1]:
                    out.append(f"errors {errors}")
                bad.extend(out)
                print(f"{'DIFFERENT' if out else 'same'}  {'phone' if phone else 'desktop'}: {name}, {len(steps)} steps" + (f" (nothing to see after: {', '.join(idle)})" if idle else "") + "".join(f"\n    {o}" for o in out), flush=True)
                for q in pages:
                    await q.context.close()

        await asyncio.gather(*(trip(n, s, False) for n, s in {**DESKTOP, **KEYS}.items() if a.only in n), *(trip(n, s, True) for n, s in PHONE.items() if a.only in n))
        await browser.close()
        print(f"{a.browser}: {len(bad)} steps differ")


if __name__ == "__main__":
    q = argparse.ArgumentParser()
    q.add_argument("old")
    q.add_argument("new")
    q.add_argument("--only", default="")
    q.add_argument("--browser", default="chromium")
    asyncio.run(main(q.parse_args()))
