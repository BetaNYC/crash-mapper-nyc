"""Every size, on the map and the chart pages: no sideways scroll, no controls over each other, no errors,
no serious accessibility problem (axe). Saves a picture of each.

  uv run --python 3.13 --with playwright python tests/browser/looks.py URL AXE_JS SHOTS_DIR [--browser webkit] [--only map]
  AXE_JS: axe.min.js from axe-core 4.x
"""
import argparse
import asyncio
import pathlib

from playwright.async_api import async_playwright

SIZES = [(377, 580), (390, 844), (466, 678), (669, 820), (820, 1180), (951, 537), (1440, 900)]
BARS = [(768, 1024), (880, 700), (1024, 768), (1180, 820)]  # and the stats bar at the widths between
PAGES = {"map": "", "layers": "#/?startDate=2026-08&endDate=2026-08&lat=40.72&lng=-73.99&zoom=12&parking=true&summons=true", "trend": "#/?view=trend&geo=city_council&primary=City%20Council%2022",
         "compare": "#/?view=compare&geo=community_board&primary=Brooklyn,%20Community%20Board%20306",
         "compare, two areas": "#/?view=compare&compare=areas&geo=community_board&primary=Brooklyn,%20Community%20Board%20306&secondary=Manhattan,%20Community%20Board%20103", "compare, none yet": "#/?view=compare&compare=areas", "vehicle": "#/?view=vehicle", "rank": "#/?view=rank&geo=borough"}
OVERLAP = """() => { // fixed controls a person can press: none may sit on another (the stats bar's fold button is meant to)
  const r = [...document.querySelectorAll('.app > button, .app > .zoom-controls, .app-header, .appbar, .app-options-filters, .app-stats-legend, .statsbar, .fab, .notes p')]
    .filter((e) => e.offsetParent !== null && !e.closest('.chart-app') && getComputedStyle(e).visibility === 'visible').map((e) => [e.className.toString().slice(0, 30), e.getBoundingClientRect()]).filter(([, b]) => b.width && b.height);
  const out = [];
  if (document.querySelector('.chart-app')) return out;
  // the words in the stats bar, as wide as the words themselves
  const words = [...document.querySelectorAll('.bar .head h6, .bar .row p, .bar .c3 h6, .bar .c3 ul, .bar .c2 h6')].map((e) => { const g = document.createRange(); g.selectNodeContents(e); return [e.innerText.slice(0, 12), e.tagName === 'UL' ? e.getBoundingClientRect() : g.getBoundingClientRect()]; });
  words.forEach(([a, x], i) => words.slice(i + 1).forEach(([b, y]) => { if (Math.min(x.right, y.right) - Math.max(x.left, y.left) > 1 && Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top) > 3) out.push(`stats: "${a}" on "${b}"`); }));
  r.forEach(([a, x], i) => r.slice(i + 1).forEach(([b, y]) => { const w = Math.min(x.right, y.right) - Math.max(x.left, y.left), h = Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top); if (w > 2 && h > 2 && a !== b && !/fold-bar/.test(b)) out.push(`${a} on ${b} (${Math.round(w)}x${Math.round(h)})`); }));
  return out; }"""


async def main(a):
    axe = pathlib.Path(a.axe).read_text()
    pathlib.Path(a.shots).mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        browser = await getattr(p, a.browser).launch(**({"channel": "chromium", "args": ["--use-angle=metal"]} if a.browser == "chromium" else {}))
        gate = asyncio.Semaphore(5)

        async def one(name, link, w, h):
            async with gate:
                phone = w < 768 or h < 500
                ctx = await browser.new_context(viewport={"width": w, "height": h}, has_touch=phone, bypass_csp=True)
                page = await ctx.new_page()
                errors = []
                page.on("pageerror", lambda e: errors.append(str(e)[:150]))
                await page.goto(a.url + link)
                await page.wait_for_function("() => /total crashes/i.test(document.body.innerText) || document.querySelector('.chart-app .detailchart')?.innerText.length > 40", timeout=30000)
                await page.wait_for_function("() => !/Loading/.test((document.querySelector('.chart-app') ?? document.body).innerText)", timeout=30000)
                await page.wait_for_timeout(1500)
                say = list(errors)
                if (wide := await page.evaluate("document.documentElement.scrollWidth - innerWidth")) > 0:
                    say.append(f"{wide} px too wide")
                say += await page.evaluate(OVERLAP)
                await page.screenshot(path=f"{a.shots}/{name}-{w}x{h}-{a.browser}.png")
                await page.evaluate(axe)
                found = await page.evaluate("axe.run(document, { resultTypes: ['violations'] }).then((r) => r.violations.filter((v) => ['serious', 'critical'].includes(v.impact)).map((v) => `${v.id}: ${v.nodes.length}, ${v.nodes[0].target}`))")
                say += found
                print(f"{'ok ' if not say else 'BAD'} {name} {w}x{h}" + "".join(f"\n      {s}" for s in say), flush=True)
                await ctx.close()
                return len(say)

        n = sum(await asyncio.gather(*(one(k, v, *s) for k, v in {**PAGES, "map, long range": "#/?startDate=2012-07&endDate=2026-12"}.items() if a.only in k for s in SIZES + (BARS if "map" in k else []))))
        await browser.close()
        print(f"{a.browser}: {n} problems")


if __name__ == "__main__":
    q = argparse.ArgumentParser()
    q.add_argument("url")
    q.add_argument("axe")
    q.add_argument("shots")
    q.add_argument("--browser", default="chromium")
    q.add_argument("--only", default="")
    asyncio.run(main(q.parse_args()))
