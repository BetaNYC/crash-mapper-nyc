"""About and What BetaNYC changed (#154, #155): every size, every contents link, axe, the keyboard, the way back, and the
same bar, menu and look as the map and chart pages.

  uv run --python 3.13 --with playwright python tests/browser/about.py URL AXE_JS SHOTS_DIR [--browser webkit]
  AXE_JS: axe.min.js from axe-core 4.x
"""
import argparse
import asyncio
import datetime
import html
import pathlib
import re

from playwright.async_api import async_playwright

SIZES = [(377, 580), (390, 844), (466, 678), (669, 820), (820, 1180), (951, 537), (1440, 900)]
VIEW = "#/?lat=40.72000&lng=-73.99000&zoom=13&startDate=2026-08&endDate=2026-09&geo=borough&identifier=Manhattan&vtruck=false&parking=true"
VIEWS = ["Map", "Trend", "Vehicle", "Compare", "Rank"]
TEXT = "document.querySelector('.app')?.innerText ?? ''"
SPOT = "(id) => { const e = document.getElementById(id), r = e.getBoundingClientRect(), h = document.querySelector('.bars').getBoundingClientRect().bottom, p = document.documentElement; return { top: r.top - h, bottom: r.bottom, end: p.scrollTop + innerHeight >= p.scrollHeight - 2 }; }"


OPEN = "document.querySelectorAll('details.fold').forEach((d) => (d.open = true))"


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
    assert await page.evaluate("new Set([...document.querySelectorAll('main a')].map((a) => getComputedStyle(a).color)).size") == 1, "links in more than one color"
    toc = page.locator(".toc a:visible")
    if w < 600:  # one column: each line under the one before it
        tops = await toc.evaluate_all("(all) => all.map((e) => e.getBoundingClientRect().top)")
        assert all(b - t >= 43 for t, b in zip(tops, tops[1:])), f"the contents are not one column: {tops}"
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
    await page.evaluate(OPEN)  # the folded parts are looked at too
    assert (wide := await page.evaluate("document.documentElement.scrollWidth - innerWidth")) <= 0, f"{wide} px too wide, unfolded"
    near = await page.evaluate("""[...document.querySelectorAll('.text :is(h2, h3, h4)')].filter((e) => !e.closest('summary')).map((e) => { const s = getComputedStyle(e); return [e.innerText, parseFloat(s.marginTop), parseFloat(s.marginBottom)]; }).filter(([, above, under]) => above < under * 2 || under < 8)""")
    assert not near, f"a heading not nearer its own text: {near}"
    for i in range(await page.locator(".to-top a").count()):  # the way back to the contents, from every section, with the focus
        up = page.locator(".to-top a").nth(i)
        await (up.tap() if touch else up.click())
        await page.wait_for_timeout(60)
        assert await page.evaluate("document.activeElement.id") == "contents", "the focus is not on the contents"
        assert await page.evaluate("(() => { const r = document.querySelector('.toc').getBoundingClientRect(), h = document.querySelector('.bars').getBoundingClientRect().bottom; return r.top >= h - 1 && r.top < h + 60; })()"), "the contents are not at the top"
    assert await page.locator("h1 + .dates").count() == 1, "no dates under the title"
    if path.endswith("about/"):  # CHEKPEDS's words as a person sees them, spaces too; then the code list
        want = re.sub(r"<[^>]+>", " ", pathlib.Path(__file__).parent.parent.joinpath("fixtures/chekpeds-about.html").read_text().replace("{new Date().getFullYear()}", str(datetime.date.today().year)).replace("><", "> <"))
        got = await page.evaluate("(() => { const s = document.getElementById('chekpeds').closest('section').cloneNode(true); s.querySelectorAll('h2, .by, .to-top').forEach((e) => e.remove()); s.querySelectorAll('h3, p, li').forEach((e) => e.append(' ')); return s.textContent; })()")
        flat = lambda t: re.sub(r"\s+([.,:;)]|'s\b)", r"\1", re.sub(r"\s+", " ", html.unescape(t))).strip()  # noqa: E731
        assert flat(got) == flat(want), "CHEKPEDS's words are not the same"
        await page.get_by_label("Find a code or word").fill("helmet")
        assert await page.locator(".codes li:visible").count() > 0
        assert await page.evaluate("document.documentElement.scrollWidth - innerWidth") <= 0
        await page.get_by_label("Find a code or word").fill("")
        await page.locator("dd details").evaluate_all("(all) => all.forEach((d) => (d.open = true))")
    # small tap targets outside running text
    small = await page.evaluate("[...document.querySelectorAll('.toc a, .back, .up a, .to-top a, summary, input')].filter((e) => e.offsetParent).map((e) => [e.innerText, e.getBoundingClientRect().height]).filter(([, x]) => x < (innerWidth >= 1024 ? 24 : 44))")
    assert not small, small
    await page.evaluate(pathlib.Path(a.axe).read_text())
    bad = await page.evaluate("axe.run(document).then((r) => r.violations.map((v) => `${v.impact} ${v.id}: ${v.nodes.length}, ${v.nodes[0].target}`))")
    assert not bad, bad


async def keyboard(page, a, touch):
    await page.goto(a.url + "about/")
    await page.wait_for_load_state("networkidle")
    key = "Alt+Tab" if a.browser == "webkit" else "Tab"  # Safari's own key for links
    seen = []
    for _ in range(20):
        await page.keyboard.press(key)
        seen.append(await page.evaluate("(document.activeElement.innerText || document.activeElement.querySelector('img')?.alt || '').replace(/\\s+/g, ' ').trim()"))
        assert await page.evaluate("getComputedStyle(document.activeElement).outlineStyle") == "solid", f"no ring on {seen[-1]}"
        if seen[-1] == "Glossary":
            break
    assert seen[:10] == ["CHEKPEDS logo", "Map", "Trend", "Vehicle", "Compare", "Rank", "About ▾", "Share", "← Back to the map", "Who makes Crash Mapper"] if not touch \
        else seen[:4] == ["☰", "← Back to the map", "Who makes Crash Mapper", "From CHEKPEDS"], seen
    assert seen[-1] == "Glossary", seen
    await page.keyboard.press("Enter")
    await page.wait_for_timeout(200)
    assert (await page.evaluate(SPOT, "glossary"))["top"] < 60
    await page.keyboard.press(key)  # goes on from the heading, not from the top
    assert await page.evaluate("document.getElementById('glossary').compareDocumentPosition(document.activeElement) & 4"), "the focus did not follow"
    await page.locator(".to-top a").last.focus()
    await page.keyboard.press("Enter")
    await page.wait_for_timeout(200)
    assert await page.evaluate("getComputedStyle(document.querySelector('.contents .toc')).outlineStyle") == "solid", "no ring on the contents"
    await page.keyboard.press(key)
    assert await page.evaluate("document.activeElement.innerText") == "Who makes Crash Mapper", "Tab does not go on to the first link"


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
    elif "/about/" in page.url and name in VIEWS:
        await page.locator(".menu").get_by_role("link", name=name, exact=True).click()
    else:
        top = page.locator(".chart-app .menu") if await page.locator(".chart-app").count() else page.locator(".menu")
        if name in ("About", "Disclaimer", "Copyright", "Help"):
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
            await page.locator(".up").get_by_text("Back to the map").click()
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
        await page.locator(".up").get_by_text("Back to Compare").click()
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
    await page.locator(".up").get_by_text("Back to the map").click()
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
    await page.evaluate("document.fonts.ready.then(() => new Promise((r) => setTimeout(r, 100)))")
    assert 0 <= (s := await page.evaluate(SPOT, "the-500"))["top"] < 60, s
    await page.goto(a.url + "#/?view=rank&geo=borough&primary=Queens")
    await page.get_by_role("link", name="How this is counted").click()
    await page.wait_for_url("**/about/#top-20")


HASH = "async () => { let was = '', n = 0; while (n < 6) { await new Promise((r) => setTimeout(r, 200)); n = location.hash === was ? n + 1 : 0; was = location.hash; } return decodeURIComponent(was); }"  # when it stays the same
RING = "geo=custom&lngLats=[[-73.99,40.74],[-73.97,40.74],[-73.97,40.76]]&area1=Here"
AREAS = ["geo=citywide", "geo=borough&identifier=Queens", "geo=community_board&identifier=306", "geo=city_council&identifier=22", "geo=neighborhood&identifier=NTA", "geo=nypd_precinct&identifier=75",
         "geo=assembly&identifier=30", "geo=senate&identifier=12", RING,
         "geo=intersection&identifier=BRONX, BRUCKNER BOULEVARD %26 EAST 138 STREET|99005"]


async def menu_like_the_maps(page, a, phone):
    """About's menu opens each view as the map's own menu does, whatever the area; and from there the map is as it was."""
    nta = await (await page.request.get(a.url + "data/boundaries/neighborhood.geojson")).json()
    areas = [x.replace("NTA", nta["features"][5]["properties"]["identifier"]) for x in AREAS]
    for i, area in enumerate(areas[::3] if phone else areas):
        to = VIEWS[1 + i % 4]
        link = f"{a.url}#/?lat=40.72000&lng=-73.99000&zoom=12&startDate=2026-08&endDate=2026-09&{area}&cinj=true&minj=true&pinj=false&cfat=true&mfat=true&pfat=true&vtruck=false&parking=true"
        await page.goto("about:blank")
        await page.goto(link)
        await numbers(page)
        was = await page.evaluate(HASH)
        await menu(page, phone, to)
        want = await page.evaluate(HASH)
        await page.goto("about:blank")
        await page.goto(link)
        await numbers(page)
        await page.evaluate(HASH)
        await menu(page, phone, "About")
        await page.wait_for_url("**/about/")
        await menu(page, phone, to)
        await page.locator(".chart-app .detailchart").wait_for()
        got = await page.evaluate(HASH)
        assert got == want, f"{area}: {got}\n not {want}"
        await menu(page, phone, "About")  # and from the chart page to the map
        await page.wait_for_url("**/about/")
        await menu(page, phone, "Map")
        await numbers(page)
        assert (got := await page.evaluate(HASH)) == was, f"{area}, back on the map: {got}\n not {was}"


async def chart_choices_stay(page, a, phone):
    """What was picked on a chart page is on the next one, through About too, and through About on the map."""
    await page.goto(a.url + "#/?view=trend&geo=borough&primary=Queens&secondary=Bronx&reference=queens&trendAggMonths=3")
    await page.locator(".chart-app .detailchart").wait_for()
    was = await page.evaluate(HASH)
    for to in ("Rank", "Map", "Trend"):
        await menu(page, phone, "About")
        await page.wait_for_url("**/about/")
        await menu(page, phone, to)
        await page.locator(".chart-app .detailchart").wait_for() if to != "Map" else await numbers(page)
        now = await page.evaluate(HASH)
    for part in ("geo=", "primary=Queens", "secondary=Bronx", "reference=queens", "trendAggMonths=3"):
        assert part in now, f"{part}: {now}\n was {was}"


async def one_look(page, a, phone):
    """The bar and the menu: the same on every page, at the same spot; the text in the panels' colors and font; About is the open page."""
    bar = ".menu-btn, .appbar img, .appbar" if phone else ".logo, .header-title, .menu > li > :is(button, a)"
    look = """(sel) => [...document.querySelectorAll(sel)].filter((e) => e.offsetParent && !e.closest('[inert]')).map((e) => { const r = e.getBoundingClientRect(), c = getComputedStyle(e);
      return [e.innerText || e.alt, Math.round(r.x), Math.round(r.y + r.height / 2), c.color, c.fontFamily, c.fontSize]; }).map((x) => (/NYC/i.test(x[0]) ? x.slice(1) : x))"""
    open_one = "[...document.querySelectorAll('.menu [aria-current], .drawer [aria-current]')].filter((e) => !e.closest('[inert]')).map((e) => e.innerText + ' ' + getComputedStyle(e).fontWeight)"
    seen = {}
    for link, name in (("", "Map"), ("#/?view=trend", "Trend"), ("#/?view=rank", "Rank"), ("about/", "About"), ("about/changes/", "About"), ("about/whats-changed/", "About")):
        await page.goto("about:blank")
        await page.goto(a.url + link)
        await page.locator(".chart-app" if "view" in link else ".appbar" if phone else ".menu").first.wait_for()
        await page.wait_for_timeout(600)
        await page.evaluate("document.fonts.ready.then(() => new Promise((r) => setTimeout(r, 300)))")  # the title is another width before Roboto is there
        assert await page.evaluate("document.fonts.check('26px Roboto')"), "no Roboto"
        seen[link] = await page.evaluate(look, bar)
        if phone:
            await page.locator('button[aria-label="Menu"]').last.click()
            assert await page.locator(".drawer li").all_inner_texts() == [*VIEWS, "", "About", "What's changed", "Disclaimer", "Copyright", "Help", "Share"]
        now = await page.evaluate(open_one)
        assert (now or phone and "change" in link) and all(re.fullmatch(name + r"( ▾)? 700", x) for x in now), f"{link}: open is {now}"
    for link, got in seen.items():
        near = len(got) == len(seen[""]) and all([v if isinstance(v, str) else 0 for v in x] == [v if isinstance(v, str) else 0 for v in y] and all(abs(p - q) <= 3 for p, q in zip([v for v in x if isinstance(v, int)], [v for v in y if isinstance(v, int)])) for x, y in zip(got, seen[""]))
        assert near, f"{link}: {got}\n not {seen['']}"  # 3 px: the open page's name is bold, so a little wider
    got = await page.evaluate("['.page', '.text p', '.text h2', '.text a'].map((s) => { const c = getComputedStyle(document.querySelector(s)); return [c.backgroundColor, c.color, c.fontFamily.split(',')[0]].join(' '); })")
    grey, cream, none = "rgb(61, 61, 61)", "rgb(255, 250, 213)", "rgba(0, 0, 0, 0)"
    assert got == [f"{grey} {cream} Roboto", f"{none} {cream} Roboto", f"{none} {cream} Roboto", f"{none} rgb(254, 204, 92) Roboto"], got


async def help_and_share(page, a, phone):
    """Help and Share open on About itself; a link in Help to About closes it and goes to the word."""
    await page.goto(a.url + "about/")
    await page.wait_for_load_state("networkidle")
    await menu(page, phone, "Share")
    await page.locator("dialog.modal").wait_for()
    assert "This page may be shared" in await page.locator("dialog.modal").inner_text()
    assert (await page.locator("dialog.modal input").input_value()).endswith("/about/")
    await page.evaluate(pathlib.Path(a.axe).read_text())
    assert not (bad := await page.evaluate("axe.run(document).then((r) => r.violations.map((v) => `${v.id}: ${v.nodes[0].target}`))")), bad
    await page.keyboard.press("Escape")
    await menu(page, phone, "Help")
    await page.locator("dialog.modal").get_by_role("link", name="Glossary").click()
    await page.wait_for_url("**/about/#glossary")
    await page.wait_for_timeout(300)
    assert await page.locator("dialog").count() == 0, "Help is still open"
    assert -1 <= (await page.evaluate(SPOT, "glossary"))["top"] < 60
    await menu(page, phone, "Disclaimer")  # from the menu, on this page
    await page.wait_for_url("**/about/#disclaimer")
    await page.wait_for_timeout(300)
    assert await page.locator(".drawer, .dropmenu").count() == 0, "the menu is still open"
    assert -1 <= (await page.evaluate(SPOT, "disclaimer"))["top"] < 60


async def folds(page, a, phone):
    """The glossary's groups: folded on a phone, open on a computer; the keyboard opens one, and so does a link to a word in it."""
    shown = "[...document.querySelectorAll('details.fold')].map((d) => d.open)"
    await page.goto(a.url + "about/")
    await page.wait_for_load_state("networkidle")
    assert await page.evaluate(shown) == [not phone] * 5
    if phone:
        await page.screenshot(path=f"{a.shots}/folded-{a.browser}.png", full_page=True)
        await page.evaluate(pathlib.Path(a.axe).read_text())
        assert not (bad := await page.evaluate("axe.run(document).then((r) => r.violations.map((v) => `${v.id}: ${v.nodes[0].target}`))")), bad
        await page.locator(".fold > summary").first.focus()
        await page.keyboard.press("Enter")
        assert await page.evaluate(shown) == [True, False, False, False, False]
        assert await page.get_by_role("term").filter(has_text="No Injury").is_visible()
        await page.evaluate("location.hash = '#codes'")  # a link followed on the page itself
        await page.wait_for_timeout(300)
        assert (await page.evaluate(shown))[4] and -1 <= (await page.evaluate(SPOT, "codes"))["top"] < 60
    for at in ("the-500", "top-20", "all-lists", "g-areas", "codes", "prototype", "changes", "visits", "outside-servers", "ai", "glossary", "chekpeds", "disclaimer"):  # every old address, opened new
        await page.goto("about:blank")
        await page.goto(a.url + "about/#" + at)
        await page.wait_for_load_state("networkidle")
        await page.wait_for_timeout(200)
        s = await page.evaluate(SPOT, at)
        assert -1 <= s["top"] and (s["top"] < 60 or s["end"]), f"#{at}: {s}"

    async def late(r):
        await asyncio.sleep(1)
        await r.continue_()
    await page.route("**/fonts.gstatic.com/**", late)  # the font comes after the page went to the word, and moves the text
    await page.goto("about:blank")
    await page.goto(a.url + "about/#the-500")
    await page.evaluate("document.fonts.ready")
    await page.wait_for_timeout(300)
    assert -1 <= (s := await page.evaluate(SPOT, "the-500"))["top"] < 60, f"a late font: {s}"


async def big_text(page, a, phone):
    """Text at 200%: nothing is cut off sideways, and the menu can still be used."""
    for path in ("about/", "about/changes/"):
        await page.goto(a.url + path)
        await page.wait_for_load_state("networkidle")
        await page.evaluate(OPEN)
        await page.evaluate("[...document.querySelectorAll('body *')].map((e) => [e, parseFloat(getComputedStyle(e).fontSize)]).forEach(([e, s]) => (e.style.fontSize = s * 2 + 'px'))")
        await page.wait_for_timeout(200)
        assert (wide := await page.evaluate("document.documentElement.scrollWidth - innerWidth")) <= 0, f"{path}: {wide} px too wide"
        await page.screenshot(path=f"{a.shots}/big-{path.strip('/').replace('/', '-')}-{'phone' if phone else 'wide'}-{a.browser}.png")
        cut = await page.evaluate("[...document.querySelectorAll('main *, .menu *')].filter((e) => e.offsetParent && !e.closest('[inert]') && e.innerText && getComputedStyle(e).display !== 'inline' && (e.scrollWidth > e.clientWidth + 1 || e.getBoundingClientRect().right > innerWidth + 1)).map((e) => e.className + ' ' + e.innerText.slice(0, 40))")
        assert not cut, cut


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
                    print(f"FAILED  {name} {w}x{h}: {str(e)[:3000]}", flush=True)
                    return 1
                finally:
                    await ctx.close()

        jobs = [run(path, *s, page_ok, path) for path in ("about/", "about/changes/") for s in SIZES if a.only in path]
        jobs += [run(c.__name__, *s, c) for c in (folds, one_look, help_and_share, big_text, menu_like_the_maps, chart_choices_stay, keyboard, there_and_back, chart_and_back, before_the_streets, words_from_the_map) for s in ((1440, 900), (390, 844)) if a.only in c.__name__]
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
