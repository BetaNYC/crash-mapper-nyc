"""Crash Mapper speed & interaction benchmark (desktop and phone, live HTTPS and local HTTP).

Uses the same byte-counting & throttling proxy model as map-speed/measure.py (1.6 Mbps, 150 ms RTT,
4x CPU throttle for --phone), extended to also proxy plain HTTP (--proxy-bypass-list=<-loopback>)
so local before/after builds are measured under identical conditions to the live site.

Usage:
  uv run -q --python 3.13 --with playwright python scripts/bench.py URL [--phone] [--repeat] [--actions] [--runs 3]
"""
import argparse
import asyncio
import gzip
import http.server
import json
import mimetypes
import pathlib
import statistics as st
import threading
import time
from urllib.parse import urlsplit
from playwright.async_api import async_playwright


def start_gzip_server(root_dir: str) -> tuple[http.server.ThreadingHTTPServer, int]:
    """Serve a static build directory with gzip + Cache-Control: max-age=600, matching GitHub Pages."""
    root = pathlib.Path(root_dir).resolve()
    gz_cache: dict[pathlib.Path, bytes] = {}
    mimetypes.add_type("application/wasm", ".wasm")
    mimetypes.add_type("application/javascript", ".mjs")

    class Handler(http.server.BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, fmt, *args):
            pass

        def do_HEAD(self):
            self._serve(head=True)

        def do_GET(self):
            self._serve(head=False)

        def _serve(self, head: bool):
            path = urlsplit(self.path).path.lstrip("/") or "index.html"
            fp = (root / path).resolve()
            if fp.is_dir():
                fp = fp / "index.html"
            if not str(fp).startswith(str(root)) or not fp.is_file():
                self.send_response(404)
                self.send_header("Content-Length", "0")
                self.end_headers()
                return
            ctype = mimetypes.guess_type(str(fp))[0] or "application/octet-stream"
            use_gz = "gzip" in (self.headers.get("Accept-Encoding") or "")
            if use_gz:
                body = gz_cache.get(fp)
                if body is None:
                    body = gzip.compress(fp.read_bytes(), compresslevel=6)
                    gz_cache[fp] = body
            else:
                body = fp.read_bytes()
            self.send_response(200)
            self.send_header("Content-Type", ctype)
            if use_gz:
                self.send_header("Content-Encoding", "gzip")
            self.send_header("Cache-Control", "max-age=600")
            self.send_header("Vary", "Accept-Encoding")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Connection", "close")
            self.end_headers()
            if not head:
                self.wfile.write(body)

    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    port = srv.server_address[1]
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()
    return srv, port


class Proxy:
    def __init__(self, bps: float, rtt: float):
        self.bps, self.rtt, self.free = bps, rtt, 0.0
        self.reset()

    def reset(self):
        self.down = 0
        self.last = time.monotonic()
        self.hosts: dict[str, int] = {}

    async def start(self) -> int:
        self.srv = await asyncio.start_server(self.client, "127.0.0.1", 0)
        return self.srv.sockets[0].getsockname()[1]

    async def client(self, r: asyncio.StreamReader, w: asyncio.StreamWriter):
        try:
            raw_head = await r.readuntil(b"\r\n\r\n")
            first_line = raw_head.split(b"\r\n", 1)[0].decode("latin1")
            method, target, version = first_line.split(" ", 2)
            if method == "CONNECT":
                host, port = target.rsplit(":", 1)
                if self.rtt:
                    await asyncio.sleep(self.rtt)
                ur, uw = await asyncio.open_connection(host, int(port))
                w.write(b"HTTP/1.1 200 OK\r\n\r\n")
                await w.drain()
                await asyncio.gather(self.pipe(r, uw), self.pipe(ur, w, host), return_exceptions=True)
            else:
                # Plain HTTP proxy request (for local http://127.0.0.1:PORT builds)
                u = urlsplit(target)
                host = u.hostname or "127.0.0.1"
                port = u.port or 80
                path = u.path or "/"
                if u.query:
                    path += "?" + u.query
                if self.rtt:
                    await asyncio.sleep(self.rtt)
                ur, uw = await asyncio.open_connection(host, port)
                # Rewrite request line to origin-form and force Connection: close for clean framing
                lines = raw_head.decode("latin1").split("\r\n")
                out_lines = [f"{method} {path} {version}"]
                for line in lines[1:]:
                    if not line:
                        continue
                    low = line.lower()
                    if low.startswith("proxy-connection:") or low.startswith("connection:"):
                        continue
                    out_lines.append(line)
                out_lines.append("Connection: close")
                uw.write(("\r\n".join(out_lines) + "\r\n\r\n").encode("latin1"))
                await uw.drain()
                await asyncio.gather(self.pipe(r, uw), self.pipe(ur, w, f"{host}:{port}"), return_exceptions=True)
        except Exception:
            pass
        finally:
            try:
                w.close()
            except Exception:
                pass

    async def pipe(self, r: asyncio.StreamReader, w: asyncio.StreamWriter, host: str | None = None):
        q: asyncio.Queue = asyncio.Queue(64)

        async def out():
            while (x := await q.get()) is not None:
                t, d = x
                await asyncio.sleep(max(0.0, t - time.monotonic()))
                w.write(d)
                await w.drain()
                if host:
                    self.last = time.monotonic()
            try:
                w.close()
            except Exception:
                pass

        task = asyncio.create_task(out())
        try:
            while d := await r.read(8192):
                t = time.monotonic() + (self.rtt if host else 0.0)
                if host:
                    self.down += len(d)
                    self.hosts[host] = self.hosts.get(host, 0) + len(d)
                    if self.bps:
                        self.free = max(self.free, t) + len(d) / self.bps
                        t = self.free
                await q.put((t, d))
        finally:
            await q.put(None)
            await task


OBS = """
window.__m = { lcp: 0, tbt: 0 };
new PerformanceObserver(l => { for (const e of l.getEntries()) window.__m.lcp = e.startTime; })
  .observe({ type: 'largest-contentful-paint', buffered: true });
new PerformanceObserver(l => { for (const e of l.getEntries()) window.__m.tbt += Math.max(0, e.duration - 50); })
  .observe({ type: 'longtask', buffered: true });
"""


async def wait_usable(page, limit_s: float) -> float:
    t0 = time.monotonic()
    await page.wait_for_function(
        "() => /total crashes/i.test(document.body.innerText)",
        timeout=limit_s * 1000,
    )
    return time.monotonic() - t0


async def get_total_text(page) -> str:
    return await page.evaluate(
        """() => {
            const m = document.body.innerText.match(/([0-9,]+)\\s+TOTAL CRASHES/i);
            return m ? m[1] : '';
        }"""
    )


async def visit(page, px: Proxy, url: str, limit: float) -> dict:
    reqs = [0]
    on_req = lambda r: reqs.__setitem__(0, reqs[0] + 1)
    page.on("request", on_req)
    px.reset()
    t0 = time.monotonic()
    await page.goto(url, wait_until="commit", timeout=limit * 1000)
    usable_s = None
    try:
        await page.wait_for_function(
            "() => /total crashes/i.test(document.body.innerText) || document.querySelectorAll('.trend svg path.line, .cards .card').length > 0",
            timeout=limit * 1000,
        )
        usable_s = time.monotonic() - t0
    except Exception:
        usable_s = -1.0
    while time.monotonic() - t0 < limit and (time.monotonic() - px.last < 3 or time.monotonic() - t0 < 4):
        await asyncio.sleep(0.1)
    page.remove_listener("request", on_req)
    m = await page.evaluate(
        """() => {
            const nav = performance.getEntriesByType('navigation')[0];
            const res = performance.getEntriesByType('resource');
            const find = (re) => {
                const e = res.find(x => re.test(x.name));
                return e ? { start_s: +(e.startTime/1e3).toFixed(2), end_s: +(e.responseEnd/1e3).toFixed(2), dur_s: +(e.duration/1e3).toFixed(2) } : null;
            };
            const speedText = document.querySelector('.speed')?.textContent || '';
            return {
                fcp: performance.getEntriesByName('first-contentful-paint')[0]?.startTime || 0,
                domReady: nav ? nav.domContentLoadedEventEnd : 0,
                ...window.__m,
                meta: find(/meta\\.json$/),
                defaultData: find(/default\\.json$/),
                parquet2026: find(/crashes\\/\\d{4}\\.parquet$/),
                chartParquet: find(/chart\\.parquet$/),
                styleJson: find(/styles\\/positron/),
                speedText,
                total: (document.body.innerText.match(/([0-9,]+)\\s+TOTAL CRASHES/i) || [])[1] || ''
            };
        }"""
    )
    return {
        "fcp_s": m["fcp"] / 1e3,
        "lcp_s": m["lcp"] / 1e3,
        "usable_s": usable_s,
        "last_byte_s": px.last - t0,
        "blocked_s": m["tbt"] / 1e3,
        "mb": px.down / 1e6,
        "requests": reqs[0],
        "hosts": {k: round(v / 1e6, 2) for k, v in sorted(px.hosts.items(), key=lambda x: -x[1])[:6]},
        "phases": {k: m[k] for k in ("meta", "defaultData", "parquet2026", "chartParquet", "styleJson", "speedText", "total")},
    }


async def open_phone_options(page):
    fab = page.locator("button.fab")
    if await fab.count() and await fab.is_visible():
        await fab.click()
        await page.wait_for_selector("section.sheet", timeout=10000)


async def ensure_details_open(page, summary_text: str):
    summary = page.locator("details.acc > summary", has_text=summary_text).first
    is_open = await summary.evaluate("el => el.parentElement.open")
    if not is_open:
        await summary.click()


async def run_actions(page, px: Proxy, phone: bool, limit: float) -> dict:
    out = {}

    # Wait until settled after initial load
    await asyncio.sleep(0.5)
    base_total = await get_total_text(page)

    # Action 1: Toggle a crash type filter (motorist injury off) -> new numbers on screen
    if phone:
        await open_phone_options(page)
        await ensure_details_open(page, "Filter by Crash Type")
    px.reset()
    t0 = time.monotonic()
    mbtn = page.get_by_role("button", name="motorist injury")
    await mbtn.scroll_into_view_if_needed()
    await mbtn.click()
    await page.wait_for_function(
        "(prev) => { const m = document.body.innerText.match(/([0-9,]+)\\s+TOTAL CRASHES/i); return m && m[1] !== prev; }",
        arg=base_total,
        timeout=limit * 1000,
    )
    t_toggle = time.monotonic() - t0
    after_toggle = await get_total_text(page)
    out["toggle_type_s"] = round(t_toggle, 2)
    out["toggle_type_mb"] = round(px.down / 1e6, 2)
    # Restore motorist injury so subsequent actions match defaults
    await mbtn.click()
    await page.wait_for_function(
        "(prev) => { const m = document.body.innerText.match(/([0-9,]+)\\s+TOTAL CRASHES/i); return m && m[1] === prev; }",
        arg=base_total,
        timeout=limit * 1000,
    )

    # Action 2: Pick an area (Community Board -> Brooklyn 6 / 306)
    if phone:
        await ensure_details_open(page, "Filter by Boundary")
    px.reset()
    t0 = time.monotonic()
    await page.get_by_role("button", name="Community Board", exact=True).click()
    if phone:
        await ensure_details_open(page, "Filter by Boundary")
    combo = page.locator("input[id^='area-combo-']").first
    await combo.scroll_into_view_if_needed()
    await combo.wait_for(state="visible", timeout=limit * 1000)
    await combo.click()
    await combo.fill("BK06")
    opt = page.locator("li[role='option']", has_text="Brooklyn 6").first
    await opt.wait_for(state="visible", timeout=limit * 1000)
    await opt.click()
    await page.wait_for_function(
        "(prev) => { const m = document.body.innerText.match(/([0-9,]+)\\s+TOTAL CRASHES/i); return m && m[1] !== prev; }",
        arg=base_total,
        timeout=limit * 1000,
    )
    out["pick_area_s"] = round(time.monotonic() - t0, 2)
    out["pick_area_mb"] = round(px.down / 1e6, 2)
    area_total = await get_total_text(page)

    # Action 3: Change dates (Start Year -> 2025, loads 2025.parquet)
    if phone:
        await open_phone_options(page)
        await ensure_details_open(page, "Filter by Date Range")
    px.reset()
    t0 = time.monotonic()
    start_year = page.locator("label", has_text="Start Year").locator("select")
    await start_year.select_option("2025")
    await page.wait_for_function(
        "(prev) => { const m = document.body.innerText.match(/([0-9,]+)\\s+TOTAL CRASHES/i); return m && m[1] !== prev; }",
        arg=area_total,
        timeout=limit * 1000,
    )
    out["change_dates_s"] = round(time.monotonic() - t0, 2)
    out["change_dates_mb"] = round(px.down / 1e6, 2)

    # Action 4: Turn on Illegal parking (311) layer
    if phone:
        await ensure_details_open(page, "Illegal Parking")
    px.reset()
    t0 = time.monotonic()
    await page.get_by_role("switch", name="Illegal parking (311)").click()
    await page.wait_for_function(
        "() => { const el = document.querySelector('.pk-line'); return el && /reports/i.test(el.textContent || '') && !/loading/i.test(el.textContent || ''); }",
        timeout=limit * 1000,
    )
    out["layer_parking_s"] = round(time.monotonic() - t0, 2)
    out["layer_parking_mb"] = round(px.down / 1e6, 2)

    # Close phone sheet before opening menu
    if phone:
        close_btn = page.locator("section.sheet button.close")
        if await close_btn.count() and await close_btn.is_visible():
            await close_btn.click()

    # Action 5: Open Trend chart page
    px.reset()
    t0 = time.monotonic()
    if phone:
        await page.get_by_role("button", name="Menu").click()
        await page.locator("nav.drawer button", has_text="Trend").click()
    else:
        await page.locator(".menu button", has_text="Trend").click()
    await page.wait_for_function(
        "() => document.querySelectorAll('.trend svg path.line').length >= 1",
        timeout=limit * 1000,
    )
    out["open_trend_s"] = round(time.monotonic() - t0, 2)
    out["open_trend_mb"] = round(px.down / 1e6, 2)
    out["totals_check"] = {"base": base_total, "after_toggle": after_toggle, "bk06": area_total}
    return out


async def main(a):
    srv = None
    url = a.url
    if a.serve_dir:
        srv, srv_port = start_gzip_server(a.serve_dir)
        url = f"http://127.0.0.1:{srv_port}/{a.hash_path}"
    px = Proxy(1.6e6 / 8 if a.phone else 0, 0.15 if a.phone else 0)
    port = await px.start()
    rows, again, acts = [], [], []
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(
                channel="chromium",
                args=["--use-angle=metal", "--disable-quic", "--proxy-bypass-list=<-loopback>"],
                proxy={"server": f"http://127.0.0.1:{port}"},
            )
            for i in range(a.runs):
                c = await b.new_context(
                    viewport={"width": 390, "height": 844} if a.phone else {"width": 1440, "height": 900},
                    is_mobile=a.phone,
                    has_touch=a.phone,
                    device_scale_factor=2,
                )
                await c.add_init_script(OBS)
                g = await c.new_page()
                if a.phone:
                    await (await c.new_cdp_session(g)).send("Emulation.setCPUThrottlingRate", {"rate": 4})
                rows.append(await visit(g, px, url, a.limit))
                if a.repeat:
                    await g.goto("about:blank")
                    again.append(await visit(g, px, url, a.limit))
                if a.actions:
                    acts.append(await run_actions(g, px, a.phone, a.limit))
                import sys
                print(f"run {i+1}/{a.runs} ok: first={rows[-1]['usable_s']:.1f}s/{rows[-1]['mb']:.2f}MB" + (f" acts={acts[-1]}" if acts else ""), file=sys.stderr, flush=True)
                await c.close()
            await b.close()
    finally:
        if srv:
            srv.shutdown()

    def med(R):
        keys = [k for k in R[0] if isinstance(R[0][k], (int, float))]
        return {k: round(st.median(r[k] for r in R), 2) for k in keys}

    print(
        json.dumps(
            {
                "url": url,
                "device": "phone" if a.phone else "desktop",
                "runs": a.runs,
                "first": med(rows),
                "again": med(again) if again else None,
                "actions": med(acts) if acts else None,
                "totals_check": acts[-1]["totals_check"] if acts else None,
                "hosts_mb": rows[-1]["hosts"],
                "phases": rows[-1]["phases"],
            },
            indent=2,
        )
    )


if __name__ == "__main__":
    q = argparse.ArgumentParser()
    q.add_argument("url", nargs="?", default="")
    q.add_argument("--serve-dir", default="")
    q.add_argument("--hash-path", default="")
    q.add_argument("--phone", action="store_true")
    q.add_argument("--repeat", action="store_true")
    q.add_argument("--actions", action="store_true")
    q.add_argument("--runs", type=int, default=3)
    q.add_argument("--limit", type=int, default=150)
    asyncio.run(main(q.parse_args()))
