"""What the page shows while something is on its way or has changed under it (tester's round 1, 2026-12-25).
Slow files are held back, so nothing here depends on the line's speed.

  uv run --python 3.13 --with playwright python tests/browser/changes.py URL [--browser firefox]
"""
import argparse
import asyncio
import json
import re

from playwright.async_api import async_playwright

BUILD = re.compile(r".*/data/meta\.json$")
TEXT = "(document.querySelector('.app')?.innerText ?? '').toLowerCase()"


async def wait(page, pattern, what, limit=20):
    for _ in range(limit * 10):
        if re.search(pattern, await page.evaluate(TEXT)):
            return
        await page.wait_for_timeout(100)
    raise AssertionError(f"{what}: no /{pattern}/ in {(await page.evaluate(TEXT))[-400:]!r}")


async def held(page, pattern):
    """Hold back every file that matches until the event is set."""
    go = asyncio.Event()

    async def slow(route):
        await go.wait()
        await route.continue_()
    await page.route(pattern, slow)
    return go


async def loading_not_old_numbers(page, base, phone):
    """A new start year: the old total must not stand under the new dates."""
    await page.goto(base + "#/?startDate=2026-11&endDate=2026-11")
    await wait(page, r"3,328 total crashes", "the first numbers")
    await page.wait_for_timeout(1500)  # the newest year is read ahead
    go = await held(page, "**/packs/**")
    if phone:
        await page.get_by_role("button", name="Map Options").click()
        await page.locator("summary", has_text="Filter by Date Range").click()
    await page.get_by_label("Start Year").select_option("2025")
    if phone:
        await page.locator(".scrim").click(position={"x": 5, "y": 5})
    await page.wait_for_timeout(300)
    text = await page.evaluate(TEXT)
    assert "2025" in text and "3,328" not in text, "the old total under the new dates"
    assert re.search(r"loading…( \d+%)?\s*\n*\s*fatalities", text), f"no Loading… where the number goes: {text[-300:]!r}"
    if phone:
        await page.locator(".statsbar").click()
        await wait(page, r"stats[\s\S]*loading…", "the Stats sheet while loading")
    go.set()
    await wait(page, r"[\d,]{6,} total crashes", "the new numbers")


async def old_list_is_gone(page, base, phone):
    """Brooklyn picked, then Council District with a slow file: Queens cannot be picked from the old list or map."""
    await page.goto(base + "#/?startDate=2026-11&endDate=2026-11&geo=borough&identifier=Brooklyn")
    await wait(page, r"total crashes", "Brooklyn")
    await page.wait_for_timeout(1500)
    go = await held(page, "**/boundaries/city_council.geojson")
    if phone:
        await page.get_by_role("button", name="Map Options").click()
        await page.locator("summary", has_text="Filter by Boundary").click()
    await page.get_by_role("button", name="City Council District", exact=True).click()
    box = page.locator("details.acc", has_text="Filter by Boundary").get_by_role("combobox")
    await box.click()
    await box.fill("Queens")
    await page.wait_for_timeout(300)
    assert await page.locator("[role=option]", has_text="Queens").count() == 0, "the old list is still offered"
    await page.keyboard.press("Enter")
    if not phone:
        await page.mouse.click(700, 330)  # and the old areas are off the map (Queens is here, once the map shows Brooklyn)
        await page.wait_for_timeout(300)
    assert not re.search("identifier=[A-Z]", page.url), page.url
    go.set()
    await box.fill("22")
    await page.locator("[role=option]", has_text="22").first.click()
    await wait(page, r"\b[1-9][\d,]* total crashes", "Council 22")
    assert "geo=city_council&identifier=22" in page.url, page.url


async def new_data(page, base, phone):
    """A new night goes out while the page is open: it says so, and one press opens the same view on the new data."""
    await page.goto(base + "#/?startDate=2026-11&endDate=2026-11")
    await wait(page, r"3,328 total crashes", "the first numbers")
    await page.wait_for_timeout(1500)
    out = True  # is the page's build gone?

    async def meta(route):
        r = await route.fetch()
        m = json.loads(await r.text())
        await route.fulfill(response=r, body=json.dumps({**m, "build": "another"} if out else m))
    await page.route(BUILD, meta)
    await page.route("**/packs/**", lambda r: r.fulfill(status=404, body="") if out else r.continue_())
    if phone:
        await page.get_by_role("button", name="Map Options").click()
        await page.locator("summary", has_text="Filter by Date Range").click()
    await page.get_by_label("Start Year").select_option("2024")
    if phone:
        await page.locator(".scrim").click(position={"x": 5, "y": 5})
    await wait(page, r"new data came out while this page was open", "the note")
    assert not re.search(r"[\d,]+ total crashes", await page.evaluate(TEXT)), "numbers of a build that is gone"
    out = False
    async with page.expect_event("load"):
        await page.get_by_role("button", name="Load it").click()
    await wait(page, r"[\d,]{6,} total crashes", "the new data")
    assert "startDate=2024-11" in page.url, page.url


async def older_site_put_back(page, base, phone):
    """An older version of the site was put back while the page is open: its meta.json names no build, and no packs are there."""
    await page.goto(base + "#/?startDate=2026-11&endDate=2026-11")
    await wait(page, r"3,328 total crashes", "the first numbers")
    await page.wait_for_timeout(1500)
    await page.route(BUILD, lambda r: r.fulfill(body='{"max_month": "2026-12"}', content_type="application/json"))
    await page.route("**/packs/**", lambda r: r.fulfill(status=404, body=""))
    if phone:
        await page.get_by_role("button", name="Map Options").click()
        await page.locator("summary", has_text="Filter by Date Range").click()
    await page.get_by_label("Start Year").select_option("2024")
    await wait(page, r"this page changed\.\s*load it again", "the note")
    assert "try again" not in await page.evaluate(TEXT), "Try again never helps here"
    await page.unroute(BUILD)
    await page.unroute("**/packs/**")
    async with page.expect_event("load"):
        await page.get_by_role("button", name="Load it again").click()
    await wait(page, r"[\d,]{6,} total crashes", "the page, loaded again")
    assert "startDate=2024-11" in page.url, page.url


async def note_over_the_sheet(page, base, phone):
    """A small phone: what a press in an open sheet could not do is said on top of the sheet, clear of its Close button."""
    if not phone:
        return
    await page.set_viewport_size({"width": 377, "height": 580})
    for build, button in ("another", "Load it"), (None, "Try again"):
        await page.goto("about:blank")
        await page.goto(base + "#/?startDate=2026-11&endDate=2026-11")
        await wait(page, r"3,328 total crashes", "the first numbers")
        await page.wait_for_timeout(1500)
        if build:
            await page.route(BUILD, lambda r: r.fulfill(body='{"build": "another"}', content_type="application/json"))
        await page.route("**/packs/*/hurtx/**", lambda r: r.fulfill(status=404, body=""))
        await page.get_by_role("button", name="Map Options").click()
        await page.locator("summary", has_text=re.compile("^data$", re.I)).click()
        await page.get_by_role("button", name=re.compile("Download Data")).click()
        await page.get_by_role("button", name=button).click(trial=True, timeout=5000)  # nothing lies over it
        await page.unroute(BUILD)
        await page.unroute("**/packs/*/hurtx/**")
        if build:
            async with page.expect_event("load"):
                await page.get_by_role("button", name=button).click()
        else:
            await page.locator(".sheet .close").click()
            assert await page.locator(".sheet").count() == 0


async def new_data_on_a_chart(page, base, phone):
    await page.goto(base + "#/?view=trend")
    await wait(page, r"people injured|injured", "Trend")
    await page.route(BUILD, lambda r: r.fulfill(body='{"build": "another"}', content_type="application/json"))
    await page.route("**/packs/**", lambda r: r.fulfill(status=404, body=""))
    if phone:
        await page.get_by_role("button", name=re.compile("Menu")).first.click()
        await page.locator(".drawer").get_by_role("button", name="Rank").click()
    else:
        await page.locator(".chart-app").get_by_role("button", name="Rank", exact=True).first.click()
    load = page.get_by_role("button", name="Load it")
    await load.click(timeout=8000, trial=True)  # on top, and it can be pressed
    text = await page.evaluate(TEXT)
    assert "try again" not in text and "did not load" not in text and "loading data" not in text, f"the chart says more than the note: {text[-300:]!r}"
    await page.unroute(BUILD)
    await page.unroute("**/packs/**")
    # the line is gone: it stays, and says so, instead of the browser's own error page
    await page.context.set_offline(True)
    await load.click()
    await wait(page, r"new data came out while this page was open\. the site does not answer now\.", "offline")
    await page.context.set_offline(False)
    async with page.expect_event("load"):
        await load.click()
    await wait(page, r"\d injuries", "the page, loaded again")
    assert "view=rank" in page.url, page.url


async def open_page(page, name, phone):
    if phone:
        await page.get_by_role("button", name="Menu", exact=True).first.click()
        await page.locator(".drawer").get_by_role("button", name=name, exact=True).click()
    else:
        await page.locator(".menu").last.get_by_role("button", name=name, exact=True).click()  # the chart page's own, when one is open


async def chart_page_offline(page, base, phone):
    """The line drops before the first chart: it says so, "Try again" waits for the line, then opens that chart."""
    await page.goto(base + "#/?startDate=2026-11&endDate=2026-11")
    await wait(page, r"3,328 total crashes", "the map")
    await page.wait_for_timeout(1000)
    await page.context.set_offline(True)
    await open_page(page, "Trend", phone)
    await wait(page, r"this page did not load", "offline")
    await page.get_by_role("button", name="Try again").click()
    await page.wait_for_timeout(500)
    await wait(page, r"this page did not load", "still offline")  # and not the browser's own error page
    await page.context.set_offline(False)
    await page.get_by_role("button", name="Try again").click()
    await page.locator(".chart-app").wait_for(timeout=15000)
    assert "view=trend" in page.url, page.url


async def chart_style_blocked(page, base, phone):
    """Only the page's style file fails: that counts as a page that did not load, never as a bare one."""
    await page.goto(base + "#/?startDate=2026-11&endDate=2026-11")
    await wait(page, r"3,328 total crashes", "the map")
    await page.wait_for_timeout(1000)
    await page.route("**/*.css", lambda r: r.abort())
    await open_page(page, "Trend", phone)
    await wait(page, r"this page did not load", "no style")
    assert await page.locator(".chart-app").count() == 0, "a page with no style"
    await page.unroute("**/*.css")
    await page.get_by_role("button", name="Try again").click()
    await page.locator(".chart-app").wait_for(timeout=15000)


async def drawn_on(page, color, near=40):
    """How many points of the screen have about this color."""
    import io
    import struct
    import zlib
    png = await page.screenshot()
    w, h = struct.unpack(">II", png[16:24])
    depth, kind = png[24], png[25]
    assert depth == 8, depth
    step = {2: 3, 6: 4}[kind]
    data, at = b"", 8
    while at < len(png):
        n = struct.unpack(">I", png[at:at + 4])[0]
        if png[at + 4:at + 8] == b"IDAT":
            data += png[at + 8:at + 8 + n]
        at += 12 + n
    raw, line, last, found = io.BytesIO(zlib.decompress(data)), w * step, bytearray(w * step), 0
    for _ in range(h):
        f, row = raw.read(1)[0], bytearray(raw.read(line))
        for x in range(line):
            a = row[x - step] if x >= step else 0
            b, c = last[x], last[x - step] if x >= step else 0
            if f == 1: row[x] = (row[x] + a) & 255  # noqa: E701
            elif f == 2: row[x] = (row[x] + b) & 255  # noqa: E701
            elif f == 3: row[x] = (row[x] + (a + b) // 2) & 255  # noqa: E701
            elif f == 4:
                p = a + b - c
                pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
                row[x] = (row[x] + (a if pa <= pb and pa <= pc else b if pb <= pc else c)) & 255
        last = row
        found += sum(1 for x in range(0, line, step) if all(abs(row[x + k] - color[k]) < near for k in range(3)))
    return found


async def no_streets(page, base, phone, block):
    await page.route(block, lambda r: r.abort())
    await page.goto(base + "#/?startDate=2026-09&endDate=2026-09")
    await wait(page, r"the streets did not load", "the note")
    await wait(page, r"[1-9][\d,]+ total crashes", "the numbers")
    await page.wait_for_timeout(1000)
    dots = await drawn_on(page, (253, 141, 60))
    assert dots > 300, f"no crash dots on the empty ground ({dots})"
    unfold = "document.querySelectorAll('details.acc').forEach((d) => (d.open = true))"

    async def options():
        if phone and not await page.locator(".sheet").count():
            await page.get_by_role("button", name="Map Options").click()
        await page.evaluate(unfold)
    await options()
    await page.get_by_role("button", name="Community Board", exact=True).click()
    await options()
    await page.get_by_role("switch", name=re.compile("Illegal parking")).click()
    await options()
    await page.get_by_role("switch", name=re.compile("Traffic summonses")).click()
    await options()
    await wait(page, r"[\d,]+ reports\. circles[\s\S]*[\d,]+ summonses\. circles", "both layers")
    assert "geo=community_board" in page.url and "parking=true" in page.url, page.url
    if phone:
        await page.locator(".sheet .close").click()
    await page.wait_for_timeout(1000)
    blue = await drawn_on(page, (55, 126, 184), 60)
    assert blue > 200, f"no parking circles ({blue})"
    if not phone:  # draw a shape
        await page.get_by_role("button", name="Custom", exact=True).click()
        for x, y in ((500, 270), (860, 290), (830, 500), (500, 270)):
            await page.mouse.click(x, y)
            await page.wait_for_timeout(350)
        await wait(page, r"showing crashes inside your area", "a drawn area")
        await wait(page, r"\b[1-9][\d,]* total crashes", "its numbers")
    before = page.url
    await page.unroute(block)
    await page.get_by_role("button", name="Try again").first.click()
    await page.wait_for_timeout(4000)
    await wait(page, r"total crashes", "with streets")
    assert "the streets did not load" not in await page.evaluate(TEXT)
    assert re.sub(r"(lat|lng)=[^&]*", "", page.url) == re.sub(r"(lat|lng)=[^&]*", "", before), page.url


async def streets_blocked(page, base, phone):
    """The street map's server is blocked: our layers, areas, drawing and numbers all work on empty ground."""
    await no_streets(page, base, phone, "https://tiles.openfreemap.org/**")


async def streets_half_blocked(page, base, phone):
    """Its list comes, but no piece of it does."""
    await no_streets(page, base, phone, re.compile(r"https://tiles\.openfreemap\.org/(?!styles)"))


async def streets_never_answer(page, base, phone):
    """While its server says nothing at all, the numbers follow every choice."""
    go = await held(page, "https://tiles.openfreemap.org/**")
    await page.goto(base + "#/?startDate=2026-11&endDate=2026-11")
    await wait(page, r"3,328 total crashes", "the numbers", 5)
    if phone:
        await page.get_by_role("button", name="Map Options").click()
    await page.evaluate("document.querySelectorAll('details.acc').forEach((d) => (d.open = true))")
    await page.get_by_role("button", name="Borough", exact=True).click()
    await page.evaluate("document.querySelectorAll('details.acc').forEach((d) => (d.open = true))")
    box = page.locator("details.acc", has_text="Filter by Boundary").get_by_role("combobox")
    await box.fill("Queens")
    await page.locator("[role=option]", has_text="Queens").first.click()
    for _ in range(20):
        text = await page.evaluate(TEXT)
        if "3,328" not in text and re.search(r"\b[1-9]\d\d total crashes", text):
            break
        await page.wait_for_timeout(100)
    else:
        raise AssertionError("the numbers wait for the street map")
    await page.wait_for_function("location.hash.includes('identifier=Queens')", timeout=12000)  # the empty ground comes by itself
    go.set()


async def phone_menu(page, base, phone):
    """A small phone: every line of the menu can be reached, Escape closes it, the focus stays in it and goes back."""
    if not phone:
        return
    await page.set_viewport_size({"width": 377, "height": 580})
    await page.goto(base + "#/?startDate=2026-11&endDate=2026-11")
    await wait(page, r"3,328 total crashes", "the map")
    menu = page.locator(".menu-btn")
    await menu.focus()
    await page.keyboard.press("Enter")
    share = page.locator(".drawer").get_by_role("button", name="Share")
    for _ in range(20):
        await page.keyboard.press("Tab")
        where = await page.evaluate("document.activeElement.closest('.drawer') ? document.activeElement.textContent : document.activeElement === document.body ? 'body' : 'outside: ' + document.activeElement.className")
        assert not where.startswith("outside"), where
    await share.scroll_into_view_if_needed()
    b = await share.bounding_box()
    assert b["y"] >= 0 and b["y"] + b["height"] <= 580, f"Share is cut off: {b}"
    await page.keyboard.press("Escape")
    await page.wait_for_timeout(200)
    assert await page.locator(".drawer").count() == 0, "Escape did nothing"
    assert await menu.evaluate("(e) => e === document.activeElement"), "the focus did not go back"
    await menu.click()  # Safari gives a pressed button no focus: Escape has nothing to go back to by itself
    await page.keyboard.press("Escape")
    await page.wait_for_timeout(250)
    assert await menu.evaluate("(e) => e === document.activeElement"), "a tap, then Escape: the focus did not go back"
    # every other way to close it: its Close button (with a key and with a tap), and the page that is open already
    for close in ("Close menu", "Map"):
        for key in (True, False):
            await menu.focus()
            await page.keyboard.press("Enter")
            button = page.locator(".drawer").get_by_role("button", name=close, exact=True)
            await (button.press("Enter") if key else button.click())
            await page.wait_for_timeout(250)
            assert await page.locator(".drawer").count() == 0, f"{close} did nothing"
            assert await menu.evaluate("(e) => e === document.activeElement"), f"{close}: the focus went to " + await page.evaluate("document.activeElement.outerHTML.slice(0, 80)")
    await menu.click()
    await page.mouse.click(360, 300)
    await page.wait_for_timeout(200)
    assert await page.locator(".drawer").count() == 0, "a tap beside it did nothing"
    assert await menu.evaluate("(e) => e === document.activeElement"), "a tap beside it lost the focus"
    await menu.click()
    await share.click()
    await page.locator("dialog.modal").wait_for()


async def hidden_map(page, base, phone):
    """Behind a chart page, Tab never lands on the map; the focus moves to the page that opened, both ways."""
    await page.goto(base + "#/?view=trend")
    await page.locator(".chart-app").wait_for()
    await page.wait_for_timeout(800)
    assert await page.evaluate("document.activeElement === document.body"), "the focus moved by itself when the page opened"
    await page.goto("about:blank")  # a new visit, not the same page with another link
    await page.goto(base + "#/?startDate=2026-11&endDate=2026-11&parking=true")
    await wait(page, r"3,328 total crashes", "the map")
    await open_page(page, "Compare", phone)
    await page.locator(".chart-app").wait_for()
    await page.wait_for_timeout(500)
    where = "(() => { const e = document.activeElement; return e === document.body ? 'body' : e.closest('.chart-app') ? 'chart' : 'map: ' + e.outerHTML.slice(0, 90); })()"
    assert await page.evaluate(where) == "chart", await page.evaluate(where)
    if not phone:
        assert await page.locator(".chart-app .menu [aria-current=page]").all_inner_texts() == ["Compare"], "which page is open"
    n = await page.evaluate("[...document.querySelectorAll('.app button, .app a, .app input, .app select, .app summary, .app [tabindex]')].filter((e) => !e.closest('.chart-app') && !e.closest('[inert]') && e.offsetParent).length")
    assert n == 0, f"{n} hidden map controls can be reached"
    for _ in range(40):
        await page.keyboard.press("Tab")
        assert not (await page.evaluate(where)).startswith("map"), await page.evaluate(where)
    await open_page(page, "Map", phone)
    await page.wait_for_timeout(500)
    assert await page.evaluate("document.activeElement !== document.body && !document.activeElement.closest('[inert]')"), "no focus back on the map"


async def zoom_buttons_follow_the_screen(page, base, phone):
    """One set of zoom buttons at every size, also after a turn from one to the other."""
    await page.goto(base + "#/?startDate=2026-11&endDate=2026-11")
    await wait(page, r"3,328 total crashes", "the map")
    for size in ((390, 844), (1440, 900), (390, 844)) if not phone else ((1440, 900), (390, 844), (1440, 900)):
        await page.set_viewport_size({"width": size[0], "height": size[1]})
        await page.wait_for_timeout(400)
        n = await page.evaluate("[...document.querySelectorAll('button')].filter((b) => /^zoom in$/i.test(b.getAttribute('aria-label') ?? '') && b.offsetParent && getComputedStyle(b).visibility === 'visible').length")
        assert n == 1, f"{n} sets at {size}"


async def stats_button_keeps_the_focus(page, base, phone):
    await page.goto(base + "#/?startDate=2026-11&endDate=2026-11")
    await wait(page, r"3,328 total crashes", "the map")
    await page.locator(".fold-bar" if phone else ".fold-stats").focus()
    for want in ("show-stats", "fold", "show-stats"):
        await page.keyboard.press("Enter")
        await page.wait_for_timeout(250)
        assert want in await page.evaluate("document.activeElement.className"), f"no focus on {want}"


async def sections_stay_as_left(page, base, phone):
    """Map Options: only the person, or its own switch turning on, moves a section. A press beside it does not."""
    is_open = "[...document.querySelectorAll('details.acc')].filter((d) => d.open).map((d) => d.querySelector('summary').textContent)"
    date, area, crash, car, top, parking, summons = every = ["Filter by Date Range", "Filter by Boundary", "Filter by Crash Type",
        "Filter by Vehicle Type Involved", "Top Intersections", "Illegal Parking (311)", "Traffic Summonses (NYPD)"]

    async def check(want, what):
        await page.wait_for_timeout(400)
        got = await page.evaluate(is_open)
        assert got == [x for x in every if x in want], f"{what}: open now {got}"

    async def press(spot):
        await (spot.tap() if phone else spot.click())

    async def options(link):
        await page.goto("about:blank")
        await page.goto(base + "#/?startDate=2026-11&endDate=2026-11" + link)
        await wait(page, r"3,328 total crashes", "the map")
        if phone:
            await press(page.get_by_role("button", name="Map Options"))

    def head(name):
        return page.locator("details.acc > summary", has_text=name)
    await options("")
    want = set() if phone else set(every)
    await check(want, "at first")
    for name, button in ((area, "City Council District"), (crash, "No Injury / Fatality"), (car, "Truck")):
        if phone:
            await press(head(name))
        await press(page.get_by_role("button", name=button, exact=True))
        await check(want := want | {name}, f"after {button}")
    if phone:
        await press(head(date))
    await page.get_by_label("Start Year").select_option("2025")
    await check(want := want | {date}, "after a new year")
    await press(head(area))
    await press(page.get_by_role("button", name="SUV", exact=True))
    await check(want := want - {area}, "a closed one, after SUV")
    for name, switch in ((top, "Top intersections"), (parking, "Illegal parking"), (summons, "Traffic summonses"), (crash, "Show as disks")):
        flip = page.get_by_role("switch", name=re.compile(switch))
        if name not in want:
            await press(head(name))
        for state in ("on", "off"):
            await press(flip)
            await check(want := want | {name}, f"{switch} {state}")
        await press(head(name))
        await page.locator("details.acc [role=switch]", has_text=switch).evaluate("(b) => b.click()")  # turned on from elsewhere
        await check(want, f"{switch} on, with its section closed")
    await options("&parking=true&inj=1")
    await check({parking, crash} if phone else set(every), "a link with two switches on")


CASES = [loading_not_old_numbers, old_list_is_gone, new_data, older_site_put_back, note_over_the_sheet, new_data_on_a_chart, chart_page_offline, chart_style_blocked, streets_blocked,
         streets_half_blocked, streets_never_answer, phone_menu, hidden_map, sections_stay_as_left, zoom_buttons_follow_the_screen, stats_button_keeps_the_focus]


async def main(a):
    async with async_playwright() as p:
        browser = await getattr(p, a.browser).launch(**({"channel": "chromium", "args": ["--use-angle=metal"]} if a.browser == "chromium" else {}))
        gate = asyncio.Semaphore(4)

        async def run(case, phone):
            async with gate:
                ctx = await browser.new_context(viewport={"width": 390, "height": 844} if phone else {"width": 1440, "height": 900}, has_touch=phone)
                ctx.set_default_timeout(8000)
                page = await ctx.new_page()
                name = f"{case.__name__} ({'phone' if phone else 'desktop'})"
                try:
                    await case(page, a.url, phone)
                    print(f"ok      {name}", flush=True)
                    return 0
                except Exception as e:  # noqa: BLE001
                    print(f"FAILED  {name}: {str(e)[:500]}", flush=True)
                    return 1
                finally:
                    await ctx.close()

        bad = sum(await asyncio.gather(*(run(c, ph) for c in CASES for ph in (False, True) if a.only in c.__name__)))
        await browser.close()
        print(f"{a.browser}: {bad} failed")
        raise SystemExit(1 if bad else 0)


if __name__ == "__main__":
    q = argparse.ArgumentParser()
    q.add_argument("url")
    q.add_argument("--browser", default="chromium")
    q.add_argument("--only", default="")
    asyncio.run(main(q.parse_args()))
