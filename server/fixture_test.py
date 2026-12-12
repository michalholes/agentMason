"""Synthetic browser verification over loopback HTTP; never contacts a chat service."""
import os
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright


fixture_path = Path(__file__).with_name("fixture.html")
fixture_html = fixture_path.read_bytes()


class FixtureHandler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path != "/fixture.html":
            self.send_error(404)
            return
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(fixture_html)))
        self.end_headers()
        self.wfile.write(fixture_html)

    def log_message(self, _format, *_args):
        pass


headless = os.environ.get("AM_FIXTURE_HEADLESS", "1").lower() not in {"0", "false", "no"}
server = ThreadingHTTPServer(("127.0.0.1", 0), FixtureHandler)
thread = Thread(target=server.serve_forever, daemon=True)
thread.start()
fixture_url = f"http://127.0.0.1:{server.server_port}/fixture.html"

with sync_playwright() as playwright:
    browser = None
    try:
        browser = playwright.chromium.launch(
            executable_path=os.environ.get("AM_FIXTURE_CHROMIUM") or None,
            headless=headless,
            chromium_sandbox=True,
        )
        context = browser.new_context()
        context.route(
            "**/*",
            lambda route: route.continue_()
            if urlsplit(route.request.url).hostname == "127.0.0.1"
            else route.abort(),
        )
        page = context.new_page()
        response = page.goto(fixture_url, wait_until="load")
        assert response is not None and response.status == 200
        assert page.url == fixture_url
        query = page.locator("#query")
        results = page.locator("#results button")
        query.fill("EX-001")
        assert results.count() == 1
        assert results.first.get_attribute("data-stable-id") == "fixture-one"
        results.first.click()
        assert page.locator("#selected").get_attribute("data-stable-id") == "fixture-one"
        query.fill("EX-002")
        assert results.count() == 2  # ambiguous: do not select
        query.fill("EX-999")
        assert results.count() == 0
        mode = "headless" if headless else "headed"
        print(f"PASS ({mode}): loopback HTTP, unique selection, stable identity, ambiguous and missing matches")
    finally:
        if browser is not None:
            browser.close()
        server.shutdown()
        server.server_close()
        thread.join(timeout=2)
