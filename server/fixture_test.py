"""Synthetic browser verification only; never connects to a real chat service."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

fixture = Path(__file__).with_name("fixture.html").resolve().as_uri()
with sync_playwright() as playwright:
    browser = playwright.chromium.launch(
        executable_path=os.environ.get("AM_FIXTURE_CHROMIUM") or None,
        headless=True,
    )
    try:
        page = browser.new_page()
        page.goto(fixture)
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
        print("PASS: unique selection, stable identity, ambiguous and missing matches")
    finally:
        browser.close()
