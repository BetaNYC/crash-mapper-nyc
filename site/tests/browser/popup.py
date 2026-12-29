"""The X that closes a pop-up (or a phone's card) can always be seen and tapped (#156), with a finger, with scroll bars that
are always on, wherever the dot is, and after its text was scrolled. Also with the keyboard, and axe on the open pop-up.

  uv run --python 3.13 --with playwright python tests/browser/popup.py URL AXE_JS SHOTS_DIR [--browser firefox]
  AXE_JS: axe.min.js from axe-core 4.x
"""
import argparse
import asyncio
import math
import pathlib

from playwright.async_api import async_playwright

SIZES = [(360, 740), (820, 600), (820, 1180), (1280, 720), (1366, 768), (1440, 900)]
AT = "#/?lat=40.72&lng=-73.99&zoom=15&startDate=2025-01&endDate=2026-09"
OPENS = {"dots": AT, "rings": AT + "&geo=community_board&identifier=103&top=1", "summonses": AT.replace("zoom=15", "zoom=17") + "&summons=true", "every layer": AT.replace("zoom=15", "zoom=16") + "&summons=true&parking=true&inj=1"}
# Chromium draws scroll bars this wide when a mouse is plugged in
BARS = "::-webkit-scrollbar { width: 15px; } ::-webkit-scrollbar-thumb { background: #999; } ::-webkit-scrollbar-track { background: #ddd; }"
CARD, X = ".crash-pop .maplibregl-popup-content, .crash-card", ".crash-pop .maplibregl-popup-close-button, .crash-card [aria-label=Close]"
# every part of the X answers a finger, nothing on top of it, and it is not where a scroll bar is
SEEN = """([card, x]) => { const e = document.querySelector(x), r = e.getBoundingClientRect(), out = [];
  if (r.width < 44 || r.height < 44) out.push(`the X is ${Math.round(r.width)}x${Math.round(r.height)}, not 44x44`);
  for (const [i, j] of [[.1, .5], [.5, .1], [.5, .5], [.9, .5], [.5, .9]]) { const t = document.elementFromPoint(r.left + r.width * i, r.top + r.height * j);
    if (!e.contains(t)) out.push(`${t?.className || t?.tagName || 'the edge of the screen'} is over the X at ${i}, ${j}`); }
  for (const b of [document.querySelector(card), ...document.querySelectorAll(`:is(${card}) *`)]) { const w = b.offsetWidth - b.clientWidth - 2 * b.clientLeft, q = b.getBoundingClientRect();
    if (w > 4 && b.scrollHeight > b.clientHeight && getComputedStyle(b).overflowY !== 'visible' && r.right > q.right - w && r.left < q.right && r.bottom > q.top && r.top < q.bottom) out.push('the X is under the scroll bar'); }
  const words = document.querySelector('.pop-text');
  if (words && words.scrollWidth > words.clientWidth) out.push('a long word makes it scroll sideways');
  const pop = document.querySelector('.crash-pop .maplibregl-popup-content')?.getBoundingClientRect(), bar = document.querySelector('.app-stats-legend')?.getBoundingClientRect();
  if (pop && bar && pop.top < bar.top && pop.bottom > bar.top + 1) out.push(`its last ${Math.round(pop.bottom - bar.top)} px are behind the stats bar`);
  const tab = document.querySelector('.fold-stats')?.getBoundingClientRect(), side = document.querySelector('.crash-pop:is(.maplibregl-popup-anchor-left, .maplibregl-popup-anchor-right) .maplibregl-popup-tip');
  if (pop && tab && pop.right > tab.left && pop.left < tab.right && pop.bottom > tab.top + 1 && pop.top < tab.bottom) out.push('the Hide stats tab is over its corner');
  if (side && getComputedStyle(side).borderTopColor !== 'rgba(0, 0, 0, 0)') out.push('its side arrow is a block');
  return out; }"""
SCROLL = "(card) => { let far = 0; for (const b of [document.querySelector(card), ...document.querySelectorAll(`:is(${card}) *`)]) { b.scrollTop = 9999; far = Math.max(far, b.scrollTop); } return far; }"


async def dots(p, areas):
    """One spot that opens something in each part of the map: [(x, y)]."""
    out = []
    for x0, y0, x1, y1 in areas:
        async def find():
            for y in range(int(y0), int(y1), 9):
                for x in range(int(x0), int(x1), 9):
                    await p.mouse.move(x, y)
                    if await p.evaluate("([x, y]) => document.elementFromPoint(x, y)?.classList.contains('maplibregl-canvas') && document.querySelector('.maplibregl-canvas').style.cursor === 'pointer'", [x, y]):
                        return x, y
        if at := await find():
            out.append(at)
    return out


async def rings(p, w, h):
    """Where the numbered rings of the picked board are, clear of the panels."""
    d = await p.evaluate("fetch('data/ix_cd.json').then((r) => r.json())")
    lon, lat, px = d["cols"].index("lon"), d["cols"].index("lat"), 512 * 2 ** 15
    y = lambda v: -math.asinh(math.tan(math.radians(v))) / (2 * math.pi) * px
    at = [(w / 2 + (r[lon] + 73.99) / 360 * px, h / 2 + y(r[lat]) - y(40.72)) for r in d["boards"]["103"]]
    free = "([x, y]) => document.elementFromPoint(x, y)?.classList.contains('maplibregl-canvas') ?? false"
    return [s for s in at if await p.evaluate(free, list(s))][:7]


async def one(browser, a, name, link, w, h, touch):
    ctx = await browser.new_context(viewport={"width": w, "height": h}, has_touch=touch)
    p = await ctx.new_page()
    bad, n, scrolled = [], 0, 0
    p.on("pageerror", lambda e: bad.append(str(e)[:150]))
    await p.goto(a.url + link)
    await p.add_style_tag(content=BARS)
    await p.wait_for_function("() => /[\\d,]{3,} total crashes/i.test(document.body.innerText)", timeout=30000)
    await p.wait_for_timeout(4000)
    m = w - (340 if w > 767 else 0)  # the map beside the panel
    spots = await rings(p, w, h) if name == "rings" else await dots(p, [(m * i, h * j, m * i + 90, h * j + 60) for i, j in [(0, .16), (.45, .4), (.3, .6), (.45, .12), (.85, .15), (.85, .45), (.03, .3), (.03, .38), (.2, .45), (.88, .7), (.94, .4), (0, .4)]])
    for k, (x, y) in enumerate(spots):
        await (p.touchscreen.tap(x, y) if touch else p.mouse.click(x, y))
        await p.wait_for_timeout(700)
        if not await p.locator(X).count():
            continue  # a circle that adds up a layer zooms in instead
        n += 1
        if k < 2:
            await p.screenshot(path=f"{a.shots}/popup-{name}-{w}x{h}{'-touch' if touch else ''}-{k}.png")
        say = await p.evaluate(SEEN, [CARD, X])
        if await p.evaluate(SCROLL, CARD):
            scrolled += 1
            say += [f"scrolled: {s}" for s in await p.evaluate(SEEN, [CARD, X])]
            if k < 2:
                await p.screenshot(path=f"{a.shots}/popup-{name}-{w}x{h}{'-touch' if touch else ''}-{k}-scrolled.png")
        if not k:
            await p.evaluate(a.axe_js)
            say += await p.evaluate("(c) => axe.run(c.split(', ').map((x) => [x]).filter(([x]) => document.querySelector(x)).map(([x]) => document.querySelector(x))[0], { resultTypes: ['violations'] }).then((r) => r.violations.filter((v) => ['serious', 'critical'].includes(v.impact)).map((v) => `axe ${v.id}: ${v.nodes[0].target}`))", CARD)
        bad += [f"dot at {x}, {y}: {s}" for s in say]
        r = await p.locator(X).first.bounding_box()
        c = (r["x"] + r["width"] / 2, r["y"] + r["height"] / 2)
        await (p.touchscreen.tap(*c) if touch else p.mouse.click(*c))
        await p.wait_for_timeout(300)
        if await p.locator(X).count():
            bad.append(f"dot at {x}, {y}: the X did not close it")
            await p.evaluate("(x) => document.querySelector(x).click()", X)
        elif w > 767 and n == 1:  # the same again, before the map moves: Tab from the text to the X, and Enter
            await p.mouse.click(x, y)
            await p.wait_for_selector(X, timeout=5000)
            for _ in range(4):
                if await p.evaluate("(x) => document.activeElement.matches(x)", X):
                    break
                await p.keyboard.press("Tab")
            await p.keyboard.press("Enter")
            await p.wait_for_timeout(200)
            if await p.locator(X).count():
                bad.append("the keyboard did not close it")
                await p.evaluate("(x) => document.querySelector(x).click()", X)
    if not n:
        bad.append("nothing opened")
    print(f"{'ok ' if not bad else 'BAD'} {name} {w}x{h}{' touch' if touch else ''}: {n} opened, {scrolled} long enough to scroll" + "".join(f"\n      {b}" for b in bad), flush=True)
    await ctx.close()
    return len(bad)


async def main(a):
    a.axe_js = pathlib.Path(a.axe).read_text()
    pathlib.Path(a.shots).mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        browser = await getattr(p, a.browser).launch(**({"channel": "chromium", "args": ["--use-angle=metal"], "ignore_default_args": ["--hide-scrollbars"]} if a.browser == "chromium" else {}))
        n = 0
        for name, link in OPENS.items():
            for w, h in SIZES:
                for touch in (True, False) if w in (1280, 1366) else (w < 1000,):
                    n += await one(browser, a, name, link, w, h, touch)
        await browser.close()
        print(f"{a.browser}: {n} problems")


if __name__ == "__main__":
    q = argparse.ArgumentParser()
    q.add_argument("url")
    q.add_argument("axe")
    q.add_argument("shots")
    q.add_argument("--browser", default="chromium")
    asyncio.run(main(q.parse_args()))
