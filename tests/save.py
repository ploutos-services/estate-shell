#!/usr/bin/env python3
"""estate-save's check: presses every button of estate/save/index.html in Chromium and reads the files it saves.

    python3 tests/save.py            the check
    python3 tests/save.py --drill    each of three faults put in on purpose must turn it red
"""
import datetime, functools, http.server, io, pathlib, re, sys, threading
from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
FAULTS = {
    "the page's styles are not written in": ("if (v && v !== shown.getPropertyValue(p))", "if (false)"),
    "every value is written on every part": ("if (v && v !== shown.getPropertyValue(p))", "if (v)"),
    "the colour behind is left out": ("out.insertBefore(r, out.firstChild)", ""),
}


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass


def run(browser, base, fault=None):
    bad, page = [], browser.new_context(accept_downloads=True, viewport={"width": 1000, "height": 900}).new_page()
    page.set_default_timeout(5000)
    if fault:
        text = (ROOT / "estate/save/estate-save.js").read_text(encoding="utf-8")
        assert text.count(fault[0]) == 1, fault
        page.route("**/estate-save.js", lambda r: r.fulfill(content_type="text/javascript", body=text.replace(*fault)))
    page.goto(base + "/estate/save/index.html")
    day, bars = datetime.date.today().isoformat(), page.locator(".estate-save")

    def ok(right, what):
        if not right: bad.append(what)

    def save(i, which):
        with page.expect_download() as d: bars.nth(i).locator("button").nth(which).click()
        return d.value.suggested_filename, pathlib.Path(d.value.path()).read_bytes()

    def look(i, name, wide, high, spots):
        try:
            file, body = save(i, 0)
            pic = Image.open(io.BytesIO(body)).convert("RGBA")
            ok(file == f"{name}-{day}.png", f"{name}: the file is called {file}")
            ok(pic.size == (wide * 2, high * 2), f"{name}: the picture is {pic.size}")
            for (x, y), want in spots.items():
                got = "#%02x%02x%02x%02x" % pic.getpixel((x * 2, y * 2))
                ok(got == want + "ff", f"{name}: {got} at {x},{y}, not {want}")
            file, body = save(i, 1); text = body.decode()
            ok(file == f"{name}-{day}.svg", f"{name}: the file is called {file}")
            ok(f'width="{wide}"' in text and f'height="{high}"' in text, f"{name}: the SVG has no size of its own")
            ok(not re.search(r"<script|\sonclick=", text), f"{name}: code is in the SVG")
        except Exception as e:
            bad.append(f"{name}: {str(e).splitlines()[0]}")

    ok(bars.count() == 7, f"{bars.count()} drawings have buttons, not 7")
    look(0, "coloured-by-the-page", 400, 200, {(200, 100): "#0a7d32", (100, 100): "#ff8800", (5, 5): "#ffffff"})
    look(1, "wide", 1200, 150, {(50, 75): "#ff0000", (1150, 75): "#0000ff"})
    look(2, "light-on-a-dark-card", 400, 120, {(200, 60): "#ffffff", (5, 5): "#10233b"})
    look(3, "letters-placed-by-use", 400, 120, {(90, 60): "#ffffff", (290, 60): "#ff0000", (200, 60): "#0a7d32"})
    bars.nth(4).locator("button").first.click(); page.wait_for_timeout(500)
    said = bars.nth(4).locator("[role=status]").inner_text()
    ok("could not be read" in said and "404" in said, f"a missing picture is not said: {said!r}")
    page.locator("summary").click()
    look(5, "folded", 400, 120, {(200, 60): "#5f3dc4"})
    look(6, "folded-2", 400, 120, {(200, 60): "#ffc107"})
    narrow = page.locator(".narrow")
    ok(narrow.locator(".estate-save").count() == 0, "the buttons scroll away with a wide drawing")
    ok(page.locator("iframe").count() == 0, "the empty page is left behind")
    page.context.close()
    return bad


def main():
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(ROOT)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base, rc = f"http://127.0.0.1:{server.server_port}", 0
    with sync_playwright() as p:
        browser = p.chromium.launch()
        if "--drill" in sys.argv:
            for what, fault in FAULTS.items():
                bad = run(browser, base, fault)
                print(("red  " if bad else "GREEN, and it should be red  ") + what + (": " + bad[0] if bad else ""))
                rc |= not bad
        else:
            bad = run(browser, base)
            print("\n".join("FAIL " + b for b in bad) or "ok   six drawings saved as PNG and SVG, the missing picture said, no code in a copy")
            rc = bool(bad)
        browser.close()
    return int(rc)


if __name__ == "__main__":
    sys.exit(main())
