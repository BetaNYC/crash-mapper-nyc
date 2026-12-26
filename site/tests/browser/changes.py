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
    unfold = "document.querySelectorAll('details.acc').forEach((d) => (d.open = true))"  # a phone folds the section after a press, as 1.0 does
    await page.evaluate(unfold)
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
    await page.evaluate(unfold)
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


CASES = [loading_not_old_numbers, old_list_is_gone, new_data, older_site_put_back, note_over_the_sheet, new_data_on_a_chart]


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
