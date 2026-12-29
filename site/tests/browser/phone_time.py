"""How long a person waits on a slow phone (390x844, 1.6 Mbps, 150 ms, 4x slower CPU): the first visit, the
second, then one tap after another in the same visit. Seconds from the tap until the new numbers show, and MB.

  uv run --python 3.13 --with playwright python tests/browser/phone_time.py URL [--trip dates|layers|charts] [--desktop] [--runs 3] [--skip-long]
"""
import argparse
import asyncio
import json
import pathlib
import statistics
import sys
import time

from playwright.async_api import async_playwright

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[3] / "scripts"))
from bench import Proxy  # noqa: E402

# the page's own controls, found by their words, on a phone's sheet or the desktop panel
JS = r"""window.t = {
  total: () => (document.body.innerText.match(/([\d,]+)\s+total crashes/i) || [])[1] || '',
  open: () => { if (!document.querySelector('.filters')) document.querySelector('button.fab')?.click(); const all = document.querySelectorAll('details.acc'); all.forEach((d) => (d.open = true)); return all.length > 0; },
  close: () => document.querySelector('.scrim')?.click(),
  date: (label, v) => { const s = [...document.querySelectorAll('.dates label')].find((l) => l.textContent.trim().toLowerCase().startsWith(label)).querySelector('select'); s.value = String(v); s.dispatchEvent(new Event('change', { bubbles: true })); },
  press: (words) => [...document.querySelectorAll('button')].find((b) => b.textContent.trim().toLowerCase() === words.toLowerCase()).click(),
  lines: () => [...document.querySelectorAll('.pk-line')].map((l) => l.textContent).join(' '),
  view: (words) => { document.querySelector('.menu-btn, .appbar .iconbtn')?.click(); setTimeout(() => t.press(words), 60); },
};"""
CHANGED = "(was) => t.total() && t.total() !== was"
CHART = "() => !!document.querySelector('%s') && !/Loading/.test(document.querySelector('.detailchart').innerText)"


async def main(a):
    px = Proxy(0 if a.desktop else 1.6e6 / 8, 0 if a.desktop else 0.15)
    port = await px.start()
    runs = []
    async with async_playwright() as p:
        browser = await p.chromium.launch(channel="chromium", args=["--use-angle=metal", "--disable-quic", "--proxy-bypass-list=<-loopback>"], proxy={"server": f"http://127.0.0.1:{port}"})
        for _ in range(a.runs):
            ctx = await browser.new_context(**({"viewport": {"width": 1440, "height": 900}} if a.desktop else {"viewport": {"width": 390, "height": 844}, "is_mobile": True, "has_touch": True, "device_scale_factor": 2}))
            await ctx.add_init_script(JS)
            page = await ctx.new_page()
            if not a.desktop:
                await (await ctx.new_cdp_session(page)).send("Emulation.setCPUThrottlingRate", {"rate": 4})
            out = {}

            async def quiet(s=2.0):
                while time.monotonic() - px.last < s:
                    await asyncio.sleep(0.1)

            async def step(name, do, done, arg=None, limit=a.limit):
                px.reset()
                t0 = time.monotonic()
                await do()
                try:
                    await page.wait_for_function(done, arg=arg, timeout=limit * 1000)
                    out[name] = [round(time.monotonic() - t0, 1), 0]
                except Exception as e:  # noqa: BLE001
                    out[name] = [f"no answer: {str(e)[:60]}", 0]
                mine = px.down
                await quiet()
                out[name][1] = round(mine / 1e6, 2)
                print(f"  {name}: {out[name][0]} s, {out[name][1]} MB (then {round((px.down - mine) / 1e6, 2)} more)", flush=True)

            async def tap(name, js, done=CHANGED, **k):
                was = await page.evaluate("t.total()")
                await step(name, lambda: page.evaluate(js), done, was, **k)

            await step("first visit", lambda: page.goto(a.url, wait_until="commit"), "() => window.t?.total()")
            out["first paint"] = [round(await page.evaluate("performance.getEntriesByName('first-contentful-paint')[0]?.startTime / 1000"), 1), 0]
            if not a.once:
                await page.goto("about:blank")
                await step("second visit", lambda: page.goto(a.url, wait_until="commit"), "() => window.t?.total()")
            await page.wait_for_function("t.open()")
            await asyncio.sleep(0.5)
            if a.trip == "dates":
                await tap("turn off motorist injury", "t.press('motorist injury')")
                await page.evaluate("t.press('motorist injury')")
                await tap("start month to September", "t.date('start month', 9)")
                await tap("start year to 2025", "t.date('start year', 2025)")
                async def council():
                    await page.evaluate("t.press('City Council District')")
                    await page.wait_for_function("document.querySelector('input[id^=area-combo-]') && t.open()")  # a phone folds the section
                    box = page.locator("input[id^='area-combo-']").first
                    await box.click(timeout=5000)
                    await box.fill("22")
                    await page.locator("li[role='option']", has_text="22").first.click()

                await step("pick Council District 22", council, CHANGED, await page.evaluate("t.total()"))
                await asyncio.sleep(1)  # a phone's sheet closes after a pick
                await page.wait_for_function("t.open()")
                await asyncio.sleep(0.5)
                if not a.skip_long:
                    await tap("that district since 2012", "t.date('start year', 2012)")
                    await tap("the whole city since 2012", "t.press('Citywide')")
                    await step("  and its dots", lambda: asyncio.sleep(0), "() => !/Loading crashes/.test(document.body.innerText)")
            if a.trip == "layers":
                await page.evaluate("t.date('start month', 8)")
                await quiet(1)
                await tap("turn on illegal parking", "t.press('Illegal parking (311)')", "() => /[\\d,]+ reports/.test(t.lines())")
                await tap("turn on traffic summonses", "t.press('Traffic summonses (NYPD)')", "() => /[\\d,]+ summonses/.test(t.lines())")
                await tap("find an address", "(() => { const i = document.querySelector('#addr'); i.focus(); i.value = '250 broadway'; i.dispatchEvent(new Event('input', { bubbles: true })); })()", "() => document.querySelectorAll('#addr-results li').length > 0")
            if a.trip == "charts":
                await page.evaluate("t.close()")
                await asyncio.sleep(0.3)
                await tap("open Trend", "t.view('Trend')", CHART % ".trend path.line")
                await tap("open Rank", "t.view('Rank')", CHART % ".cards .card")
                await tap("open Compare", "t.view('Compare')", CHART % ".compare .sums, .compare .empty")
            runs.append(out)
            await ctx.close()
        await browser.close()
    med = {k: [statistics.median(r[k][i] for r in runs) if all(not isinstance(r[k][i], str) for r in runs) else runs[0][k][i] for i in (0, 1)] for k in runs[0]}
    print(json.dumps({"url": a.url, "trip": a.trip, "device": "desktop" if a.desktop else "phone", "runs": a.runs, "seconds and MB": med}))


if __name__ == "__main__":
    q = argparse.ArgumentParser()
    q.add_argument("url")
    q.add_argument("--desktop", action="store_true")
    q.add_argument("--runs", type=int, default=1)
    q.add_argument("--trip", default="dates", choices=["dates", "layers", "charts"], help="what to tap after the first visit; each is about a minute")
    q.add_argument("--skip-long", action="store_true")
    q.add_argument("--once", action="store_true", help="skip the second visit")
    q.add_argument("--limit", type=int, default=40, help="give up on a step after this many seconds")
    asyncio.run(main(q.parse_args()))
