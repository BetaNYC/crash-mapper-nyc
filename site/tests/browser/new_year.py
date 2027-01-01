"""A New Year rehearsal in the browser: the built page on each night's made-up data (pipeline/test_new_year.py), with
the page's clock set to that night. Every number is checked against the made-up crashes themselves.

  uv run --python 3.13 --with playwright --with duckdb python tests/browser/new_year.py BUILD_FOLDER [--data FOLDER] [--browser firefox]

BUILD_FOLDER: the site as built for BASE_PATH=/crash-mapper-nyc. --data: a folder test_new_year.py filled, to not make it again.
"""
import argparse
import asyncio
import csv
import functools
import http.server
import pathlib
import re
import sys
import tempfile
import threading

from playwright.async_api import async_playwright

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[3] / "pipeline"))
from test_new_year import FIRST, NIGHTS, days, months, per_day, rehearse  # noqa: E402

BASE = "/crash-mapper-nyc/"
TEXT = "(document.querySelector('.app')?.innerText ?? '').replace(/\\s+/g, ' ')"
WRONG = re.compile(r"NaN|undefined|Infinity|\bnull\b")
MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
nice = lambda m: f"{MON[int(m[5:]) - 1]} {m[:4]}"  # noqa: E731
before = lambda m, n=1: months("2020-01", m)[-1 - n]  # noqa: E731


def hurt(first: str, last: str, newest) -> int:
    """How many made-up crashes hurt someone (one person each) in these months."""
    return sum(sum(k % 4 > 0 for k in range(per_day(d))) for d in days(FIRST, newest) if first <= f"{d:%Y-%m}" <= last)


async def night(browser, base, name, say):
    today, newest, _ = NIGHTS[name]
    top, first = f"{newest:%Y-%m}", f"{FIRST:%Y-%m}"
    default = min(before(f"{today:%Y-%m}"), top)
    ctx = await browser.new_context(viewport={"width": 1440, "height": 900}, accept_downloads=True)
    ctx.set_default_timeout(15000)
    # an empty street map: nothing here is about the streets
    await ctx.route(re.compile(r"openfreemap"), lambda r: r.fulfill(json={"version": 8, "sources": {}, "layers": [], "glyphs": "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf"})
                    if "/styles/" in r.request.url else r.abort())

    async def text(link, until, what):
        page = await ctx.new_page()
        page.on("pageerror", lambda e: say(f"{what}: error {str(e)[:120]}"))
        await page.clock.set_fixed_time(f"{today}T15:00:00-05:00")
        await page.goto(base + link)
        for _ in range(200):
            t = await page.evaluate(TEXT)
            if re.search(until, t, re.I):
                break
            await page.wait_for_timeout(100)
        else:
            say(f"{what}: never showed /{until}/: {t[-300:]!r}")
        await page.wait_for_timeout(300)
        t = await page.evaluate(TEXT)
        if m := WRONG.search(t + await page.evaluate("[...document.querySelectorAll('.app svg *')].map((e) => [...e.attributes].map((a) => a.value).join(' ')).join(' ')")):
            say(f"{what}: {m.group(0)} on the page")
        if re.search(r"crash data did not|dates did not load|data did not load", t):
            say(f"{what}: did not load")
        return page, t

    def total(t, a, b, what):
        n, last = hurt(a, b, newest), max(d for d in days(FIRST, newest) if f"{d:%Y-%m}" == b)
        m = re.search(r"From (\S+) – (\S+) ([\d,]+) Total Crashes", t, re.I) or re.search(r"From (\S+) – (\S+).*?([\d,]+) Total Crashes", t, re.I)
        got = m and (m[1], m[2], int(m[3].replace(",", "")))
        if got != (f"{a}-01", f"{last}", n):
            say(f"{what}: {got}, not {(f'{a}-01', f'{last}', n)}")

    async def picked(page):
        return [await page.get_by_label(x).input_value() for x in ("Start Year", "Start Month", "End Year", "End Month")]
    done = r"[\d,]+ total crashes"

    # the page as it opens: last month, and the menus
    page, t = await text("", done, "first view")
    total(t, default, default, "first view")
    if (await picked(page)) != [default[:4], str(int(default[5:]))] * 2:
        say(f"first view: the menus say {await picked(page)}, not {default}")
    years = await page.get_by_label("End Year").locator("option").all_inner_texts()
    if years != [str(y) for y in range(int(top[:4]), int(first[:4]) - 1, -1)]:
        say(f"the year menu has {years}")
    # the newest year, then a month it does not have yet: the menu never shows one over the newest month's numbers
    await page.get_by_label("End Year").select_option(top[:4])
    if top[5:] != "12" and await page.get_by_label("End Month").locator("option", has_text="December").evaluate("(o) => !o.disabled"):  # not is_enabled(): it can say yes to a grey one
        await page.get_by_label("End Month").select_option("12")
        await page.wait_for_timeout(1500)
        if (p := await picked(page))[2:] != [top[:4], str(int(top[5:]))]:
            say(f"December {top[:4]} picked: the menus say {p}, over the numbers up to {top}")
    await page.get_by_label("End Month").select_option(str(int(top[5:])))
    await page.wait_for_timeout(1500)
    total(await page.evaluate(TEXT), default, top, "to the newest month")
    await page.close()

    # links: the newest month, one a month too late, an old one
    for link, a, b in ((top, top, top), ("2027-05", top, top), ("2026-11", "2026-11", "2026-11")):
        page, t = await text(f"#/?startDate={link}&endDate={link}", done, f"link to {link}")
        total(t, a, b, f"link to {link}")
        await page.close()

    # December to the newest month, all layers, then the CSV
    page, t = await text(f"#/?startDate=2026-12&endDate={top}&parking=true&summons=true&inj=1", r"[\d,]+ reports.*(summons data covers|has not published)", "layers")
    total(t, "2026-12", top, "layers")
    n = sum(3 for d in days(FIRST, newest) if "2026-12" <= f"{d:%Y-%m}")
    if not re.search(rf"\b{n:,} reports\.", t):
        say(f"layers: not {n} parking reports: {re.findall(r'[^.]{0,40}reports', t)[:3]}")
    lines = re.findall(r"(?:\d[\d,]* summonses|Summons data covers|No summonses|NYPD has not)[^.]*\.", t)
    print(f"  {name}: {lines[0] if lines else 'no summonses line'}")
    if name == "apr20" and not (lines and re.match(r"300 summonses \(.*NYPD has not published December 2026 yet\)", lines[0])):
        say(f"layers: the summonses line is {lines[:1]}")
    await page.evaluate("document.querySelectorAll('details.acc').forEach((d) => (d.open = true))")
    async with page.expect_download() as d:
        await page.get_by_role("button", name=re.compile("^Download Data")).first.click()
    rows = list(csv.DictReader(pathlib.Path(await (await d.value).path()).open()))
    dates = sorted({r[next(k for k in r if "date" in k.lower())][:7] for r in rows})
    if len(rows) != hurt("2026-12", top, newest) or dates != months("2026-12", top):
        say(f"CSV: {len(rows)} rows of {dates}")
    await page.close()
    if name == "apr20":
        page, t = await text("#/?startDate=2026-11&endDate=2026-11&summons=true", r"Summons data covers|No summonses|NYPD has not published", "a month NYPD does not have")
        if "NYPD has not published November 2026 yet, so no summonses show" not in t:
            say(f"November's summonses: {re.findall(r'(?:Summons data covers|No summonses)[^.]*', t)[:1]}")
        await page.close()

    # Trend as it opens: a year, ending at a month that has crashes
    end = min(f"{today:%Y-%m}", top)
    page, t = await text("#/?view=trend", r"People injured or killed citywide", "Trend")
    if f"{nice(before(end, 12))} — {nice(end)} (13 months)".lower() not in t.lower():
        say(f"Trend opens with {re.findall(r'[A-Za-z]{3} 20.. — [^)]*.', t)[:1]}, not up to {nice(end)}")
    box = await page.locator(".trend .overlay").bounding_box()
    await page.mouse.move(box["x"] + box["width"] - 2, box["y"] + 40)
    tip = await page.locator(".trend .tip-t").all_text_contents()
    if tip != [nice(end), f"Citywide: {hurt(end, end, newest):,}"]:
        say(f"Trend's last point: {tip}, not {nice(end)}, {hurt(end, end, newest)}")
    await page.close()
    # a link made for the newest month there will ever be: no false 0 after the data ends
    page, t = await text(f"#/?view=trend&p1start=2026-10&p1end=2027-06", r"People injured or killed citywide", "Trend, a late link")
    box = await page.locator(".trend .overlay").bounding_box()
    await page.mouse.move(box["x"] + box["width"] - 2, box["y"] + 40)
    if (tip := await page.locator(".trend .tip-t").all_text_contents()) != [nice(top), f"Citywide: {hurt(top, top, newest):,}"]:
        say(f"Trend, a late link: the last point is {tip}")
    await page.close()

    # Compare and Vehicle: December to the newest month against the year before
    dates = f"p1start=2026-12&p1end={top}&p2start=2025-12&p2end={before(top, 12)}"
    page, t = await text(f"#/?view=compare&{dates}", r"\d+ injured", "Compare")
    a, b = hurt("2026-12", top, newest), hurt("2025-12", before(top, 12), newest)
    if [int(x.replace(",", "")) for x in re.findall(r"([\d,]+) injured", t)[:2]] != [a, b] or "Select two periods" in t:
        say(f"Compare: {re.findall(r'[\d,]+ injured', t)[:2]}, not {a} and {b}")
    await page.close()
    page, t = await text("#/?view=compare", r"\d+ injured", "Compare as it opens")
    if "Select two periods" in t or f"{nice(before(end, 12))} – {nice(end)}".lower() not in t.lower():
        say(f"Compare opens with {re.findall(r'[A-Za-z]{3} 20.. – [A-Za-z]{3} 20..', t)[:2]}")
    await page.close()
    page, t = await text(f"#/?view=vehicle&{dates}", r"injur", "Vehicle")
    await page.close()

    # Rank: 24 months, up to the newest
    page, t = await text("#/?view=rank&geo=borough", r"1 / \d", "Rank")
    if f"{nice(before(top, 24))} — {nice(top)}".lower() not in t.lower():
        say(f"Rank says {re.findall(r'[A-Za-z]{3} 20.. — [A-Za-z]{3} 20..', t)}")
    await page.close()
    await ctx.close()


async def main(a, folder):
    root = folder / "site"
    for n in NIGHTS:
        here = root / n / BASE.strip("/")
        here.mkdir(parents=True)
        for f in pathlib.Path(a.build).resolve().iterdir():
            if f.name != "data":
                (here / f.name).symlink_to(f)
        (here / "data").symlink_to((a.data or folder / "data") / n)

    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *_):
            pass
    servers = {n: http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=root / n)) for n in NIGHTS}
    for s in servers.values():
        threading.Thread(target=s.serve_forever, daemon=True).start()
    bad = []
    async with async_playwright() as p:
        browser = await getattr(p, a.browser).launch(**({"channel": "chromium", "args": ["--use-angle=metal"]} if a.browser == "chromium" else {}))
        gate = asyncio.Semaphore(3)

        async def one(n, s):
            async with gate:
                said = []
                try:
                    await night(browser, f"http://127.0.0.1:{s.server_port}{BASE}", n, lambda x: said.append(x) if x not in said else None)
                except Exception as e:  # noqa: BLE001
                    said.append(f"stopped: {str(e)[:300]}")
                bad.extend(said)
                print(f"{'FAILED' if said else 'ok'}  {n}, on {NIGHTS[n][0]}" + "".join(f"\n    {x}" for x in said), flush=True)
        await asyncio.gather(*(one(n, s) for n, s in servers.items() if a.only in n))
        await browser.close()
    print(f"{a.browser}: {len(bad)} failed")
    return bool(bad)


if __name__ == "__main__":
    q = argparse.ArgumentParser()
    q.add_argument("build")
    q.add_argument("--data", type=lambda x: pathlib.Path(x).resolve())
    q.add_argument("--only", default="")
    q.add_argument("--browser", default="chromium")
    args = q.parse_args()
    with tempfile.TemporaryDirectory(prefix="new-year-page-") as tmp:
        tmp = pathlib.Path(tmp)
        if not args.data:
            print({n: b or "built" for n, b in rehearse(tmp / "root", tmp / "data").items()})
        sys.exit(asyncio.run(main(args, tmp)))
