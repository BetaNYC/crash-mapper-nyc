"""About and What BetaNYC changed (#154): every size, every contents link, axe, the keyboard, and the way back.

  uv run --python 3.13 --with playwright python tests/browser/about.py URL AXE_JS SHOTS_DIR [--browser webkit]
  AXE_JS: axe.min.js from axe-core 4.x
"""
import argparse
import asyncio
import pathlib
import re

from playwright.async_api import async_playwright

SIZES = [(377, 580), (390, 844), (466, 678), (669, 820), (820, 1180), (951, 537), (1440, 900)]
VIEW = "#/?lat=40.72000&lng=-73.99000&zoom=13&startDate=2026-08&endDate=2026-09&geo=borough&identifier=Manhattan&vtruck=false&parking=true"
TEXT = "document.querySelector('.app')?.innerText ?? ''"
SPOT = "(id) => { const e = document.getElementById(id), r = e.getBoundingClientRect(), h = document.querySelector('header').getBoundingClientRect().bottom, p = document.documentElement; return { top: r.top - h, bottom: r.bottom, end: p.scrollTop + innerHeight >= p.scrollHeight - 2 }; }"


async def page_ok(page, a, path, w, h, touch):
    errors, asked = [], []
    page.on("pageerror", lambda e: errors.append(str(e)[:150]))
    page.on("request", lambda r: asked.append(r.url))
    await page.goto(a.url + path)
    await page.wait_for_load_state("networkidle")
    assert not errors, errors
    assert not (big := [u for u in asked if re.search(r"/packs/|\.parquet|openfreemap|vimeo|duckdb", u)]), big
    assert (wide := await page.evaluate("document.documentElement.scrollWidth - innerWidth")) <= 0, f"{wide} px too wide"
    await page.screenshot(path=f"{a.shots}/{path.strip('/').replace('/', '-')}-{w}x{h}-{a.browser}.png")
    assert await page.evaluate("new Set([...document.querySelectorAll('main a:not(.back)')].map((a) => getComputedStyle(a).color)).size") == 1, "links in more than one color"
    toc = page.locator(".toc a")
    beside = (await page.locator(".toc").bounding_box())["x"] + (await page.locator(".toc").bounding_box())["width"] <= (await page.locator(".text").bounding_box())["x"]
    assert beside == (w >= 1024), "the contents box: beside the text on a computer, above it on a phone"
    for i in range(await toc.count()):
        link = toc.nth(i)
        await (link.tap() if touch else link.click())
        await page.wait_for_timeout(60)
        words, at = (await link.inner_text()).lower(), (await link.get_attribute("href"))[1:]
        heading = (await page.locator(f"#{at}").inner_text()).lower()
        assert words == heading, f"{words!r} goes to {heading!r}"
        s = await page.evaluate(SPOT, at)
        assert s["top"] >= -1 and s["bottom"] <= h and (s["top"] < 60 or s["end"]), f"{at}: {s}"
        if beside:
            assert await link.evaluate("(e) => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }"), "the box left the screen"
    if path.endswith("about/"):  # the code list
        await page.get_by_label("Find a code or word").fill("helmet")
        assert await page.locator(".codes li:visible").count() > 0
        assert await page.evaluate("document.documentElement.scrollWidth - innerWidth") <= 0
        await page.get_by_label("Find a code or word").fill("")
        await page.locator("dd details").evaluate_all("(all) => all.forEach((d) => (d.open = true))")
    # small tap targets outside running text
    small = await page.evaluate("[...document.querySelectorAll('.toc a, .back, .up a, summary, input')].map((e) => [e.innerText, e.getBoundingClientRect().height]).filter(([, x]) => x < (innerWidth >= 1024 ? 24 : 44))")
    assert not small, small
    await page.evaluate(pathlib.Path(a.axe).read_text())
    bad = await page.evaluate("axe.run(document).then((r) => r.violations.map((v) => `${v.impact} ${v.id}: ${v.nodes.length}, ${v.nodes[0].target}`))")
    assert not bad, bad


async def keyboard(page, a, *_):
    await page.goto(a.url + "about/")
    await page.wait_for_load_state("networkidle")
    key = "Alt+Tab" if a.browser == "webkit" else "Tab"  # Safari's own key for links
    seen = []
    for _ in range(12):
        await page.keyboard.press(key)
        seen.append(await page.evaluate("(document.activeElement.innerText || document.activeElement.querySelector('img')?.alt || '').replace(/\\s+/g, ' ').trim()"))
        assert await page.evaluate("getComputedStyle(document.activeElement).outlineStyle") == "solid", f"no ring on {seen[-1]}"
        if seen[-1] == "Glossary":
            break
    assert seen[:3] == ["CHEKPEDS logo", "← Back to the map", "About this prototype"] and seen[-1] == "Glossary", seen
    await page.keyboard.press("Enter")
    await page.wait_for_timeout(200)
    assert (await page.evaluate(SPOT, "glossary"))["top"] < 60
    await page.keyboard.press(key)  # goes on from the heading, not from the top
    assert await page.evaluate("document.getElementById('glossary').compareDocumentPosition(document.activeElement) & 4"), "the focus did not follow"


async def numbers(page):
    for _ in range(200):
        t = await page.evaluate(TEXT)
        if (m := re.search(r"([\d,]+)\s+total crashes", t, re.I)) and "Loading" not in t:
            return m[1]
        await page.wait_for_timeout(100)
    raise AssertionError("no numbers")


async def menu(page, phone, name):
    if phone:
        await page.locator('button[aria-label="Menu"]').last.click()
        await page.locator(".drawer").get_by_text(name, exact=True).click()
    else:
        top = page.locator(".chart-app .menu") if await page.locator(".chart-app").count() else page.locator(".app-header .menu")
        if name in ("About", "Disclaimer", "Copyright"):
            await top.get_by_role("button", name="About").click()
            await top.get_by_role("menuitem", name=name, exact=True).click()
        else:
            await top.get_by_role("button", name=name, exact=True).click()


async def there_and_back(page, a, phone):
    """The map with its filters and layers: by our link, and by the browser's own Back."""
    await page.goto(a.url + VIEW)
    n = await numbers(page)
    await page.wait_for_function("location.hash.includes('parking=true') && location.hash.includes('vsuv=')")
    await page.wait_for_timeout(1000)
    was = await page.evaluate("location.hash")
    assert "vtruck=false" in was and "identifier=Manhattan" in was, was
    for own in (True, False):
        await menu(page, phone, "About")
        await page.wait_for_url("**/about/")
        if own:
            await page.locator("header").get_by_text("Back to the map").click()
        else:
            await page.locator(".text").get_by_role("link", name="What BetaNYC changed").first.click()
            await page.wait_for_url("**/about/changes/")
            await page.go_back()
            await page.wait_for_url("**/about/")
            await page.go_back()
        await page.wait_for_url(re.compile(r"/#/\?"))
        assert await numbers(page) == n
        await page.wait_for_timeout(1500)
        assert await page.evaluate("location.hash") == was, f"{await page.evaluate('location.hash')}\n not {was}"
        assert await page.locator(".drawer, .dropmenu").count() == 0, "the menu is still open"
    await menu(page, phone, "Disclaimer")
    await page.wait_for_url("**/about/#disclaimer")
    await page.wait_for_timeout(300)
    assert (s := await page.evaluate(SPOT, "disclaimer"))["top"] >= -1 and s["bottom"] < 580, s


async def chart_and_back(page, a, phone):
    """A chart page, and then the map behind it: a chart's link does not hold the map's choices."""
    await page.goto(a.url + VIEW)
    n = await numbers(page)
    await page.wait_for_timeout(1500)
    was = await page.evaluate("location.hash")
    await menu(page, phone, "Compare")
    await page.locator(".chart-app .detailchart").wait_for()
    await page.wait_for_timeout(1000)
    chart = await page.evaluate("location.hash")
    for _ in range(2):  # twice: the second time the map was never opened
        await menu(page, phone, "About")
        await page.wait_for_url("**/about/")
        await page.locator("header").get_by_text("Back to Compare").click()
        await page.locator(".chart-app .detailchart").wait_for()
        await page.wait_for_timeout(1000)
        assert await page.evaluate("location.hash") == chart
    await menu(page, phone, "Map")
    assert await numbers(page) == n
    await page.wait_for_timeout(2500)
    assert await page.evaluate("location.hash") == was, f"{await page.evaluate('location.hash')}\n not {was}"


async def before_the_streets(page, a, phone):
    """A choice made while the street map is still on its way comes back too."""
    await page.route("**/tiles.openfreemap.org/**", lambda r: None)  # never answers
    await page.goto(a.url + VIEW)
    n = await numbers(page)
    if phone:
        await page.get_by_role("button", name="Map Options").click()
        await page.locator("summary", has_text="Filter by Vehicle").click()
    await page.get_by_role("button", name="SUV", exact=True).click()
    await page.wait_for_timeout(300)
    assert (now := await numbers(page)) != n
    if phone:
        await page.locator(".sheet .close").click()
    await menu(page, phone, "About")
    await page.wait_for_url("**/about/")
    await page.locator("header").get_by_text("Back to the map").click()
    assert await numbers(page) == now
    assert re.search("vsuv=false.*parking=true", page.url), page.url


async def words_from_the_map(page, a, phone):
    """"About this list" and "How this is counted" land on their own entry."""
    await page.goto(a.url + "#/?startDate=2026-09&endDate=2026-09&geo=intersection")
    await numbers(page)
    if phone:
        await page.get_by_role("button", name="Map Options").click()
        await page.locator("summary", has_text="Filter by Boundary").click()
    await page.get_by_role("link", name="About this list").click()
    await page.wait_for_url("**/about/#the-500")
    await page.wait_for_timeout(300)
    assert 0 <= (await page.evaluate(SPOT, "the-500"))["top"] < 60
    await page.goto(a.url + "#/?view=rank&geo=borough&primary=Queens")
    await page.get_by_role("link", name="How this is counted").click()
    await page.wait_for_url("**/about/#top-20")


async def main(a):
    pathlib.Path(a.shots).mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        browser = await getattr(p, a.browser).launch(**({"channel": "chromium", "args": ["--use-angle=metal"]} if a.browser == "chromium" else {}))
        gate = asyncio.Semaphore(4)

        async def run(name, w, h, case, *more):
            async with gate:
                touch = w < 768 or h < 500
                ctx = await browser.new_context(viewport={"width": w, "height": h}, has_touch=touch, bypass_csp=True)
                ctx.set_default_timeout(15000)
                page = await ctx.new_page()
                try:
                    await case(page, a, *more, *((w, h, touch) if case is page_ok else (touch,)))
                    print(f"ok      {name} {w}x{h}", flush=True)
                    return 0
                except Exception as e:  # noqa: BLE001
                    print(f"FAILED  {name} {w}x{h}: {str(e)[:700]}", flush=True)
                    return 1
                finally:
                    await ctx.close()

        jobs = [run(path, *s, page_ok, path) for path in ("about/", "about/changes/") for s in SIZES if a.only in path]
        jobs += [run(c.__name__, *s, c) for c in (keyboard, there_and_back, chart_and_back, before_the_streets, words_from_the_map) for s in ((1440, 900), (390, 844)) if a.only in c.__name__]
        bad = sum(await asyncio.gather(*jobs))
        await browser.close()
        print(f"{a.browser}: {bad} failed of {len(jobs)}")
        raise SystemExit(1 if bad else 0)


if __name__ == "__main__":
    q = argparse.ArgumentParser()
    q.add_argument("url")
    q.add_argument("axe")
    q.add_argument("shots")
    q.add_argument("--browser", default="chromium")
    q.add_argument("--only", default="")
    asyncio.run(main(q.parse_args()))
