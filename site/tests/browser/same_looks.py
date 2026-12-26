"""Two builds, picture against picture, at every size, with panels, cards and menus open. The street map itself is
hidden (its tiles load in any order); everything over it is compared pixel by pixel.

  uv run --python 3.13 --with playwright --with pillow python tests/browser/same_looks.py OLD_URL NEW_URL SHOTS_DIR
"""
import argparse
import asyncio
import io
import pathlib

from PIL import Image, ImageChops
from playwright.async_api import async_playwright

from looks import PAGES, SIZES
from same_pages import settle

PRESS = "(w) => { const b = [...document.querySelectorAll('button, summary')].find((e) => e.offsetParent && e.textContent.trim().startsWith(w)); b?.click(); return !!b; }"
MORE = {"sheet": ("", "⚲ Map Options"), "stats": ("", "From "), "menu": ("", "☰"), "legend": (PAGES["layers"], "Legend"), "options folded": ("", "Map Options"),
        "chart options": (PAGES["trend"], "⚲ Chart Options"), "drawing": ("#/?geo=custom&lngLats=[[-73.99,40.74],[-73.97,40.74],[-73.97,40.76]]", "Draw again"), "full": ("#/?full=true", ""), "help": ("", "Help")}
QUIET = "* { transition: none !important; animation: none !important; caret-color: transparent !important; } .maplibregl-canvas { visibility: hidden !important; } .maplibregl-ctrl-attrib { visibility: hidden !important; }"


async def main(a):
    pathlib.Path(a.shots).mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        browser = await p.chromium.launch(channel="chromium", args=["--use-angle=metal"])
        gate, bad, seen = asyncio.Semaphore(6), 0, 0

        async def shot(base, link, press, w, h):
            ctx = await browser.new_context(viewport={"width": w, "height": h}, has_touch=w < 768 or h < 500)
            page = await ctx.new_page()
            await page.goto(base + link)
            await settle(page, 30)
            await page.add_style_tag(content=QUIET)
            hit = await page.evaluate(PRESS, press) if press else True
            await page.wait_for_timeout(700)
            png = await page.screenshot()
            await ctx.close()
            return hit, Image.open(io.BytesIO(png)).convert("RGB")

        async def pair(name, link, press, w, h):
            nonlocal bad, seen
            async with gate:
                (hit, old), (_, new) = await asyncio.gather(shot(a.old, link, press, w, h), shot(a.new, link, press, w, h))
            if not hit:
                return  # that size has no such button
            seen += 1
            diff = ImageChops.difference(old, new).convert("L").point(lambda v: 255 if v > 40 else 0)  # not the last shade of an edge
            box = diff.getbbox()
            if box and diff.histogram()[255] > 30:
                bad += 1
                old.save(f"{a.shots}/{name}-{w}x{h}-old.png")
                new.save(f"{a.shots}/{name}-{w}x{h}-new.png")
                print(f"DIFFERENT  {name} {w}x{h}: {box}", flush=True)

        todo = [(k, v, "", *s) for k, v in PAGES.items() for s in SIZES] + [(k, *v, *s) for k, v in MORE.items() for s in SIZES]
        await asyncio.gather(*(pair(*t) for t in todo if a.only in t[0]))
        await browser.close()
        print(f"{seen} pictures, {bad} differ")


if __name__ == "__main__":
    q = argparse.ArgumentParser()
    q.add_argument("old")
    q.add_argument("new")
    q.add_argument("shots")
    q.add_argument("--only", default="")
    asyncio.run(main(q.parse_args()))
