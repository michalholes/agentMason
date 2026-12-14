#!/usr/bin/env python3
"""Read-only probe: navigate the profile browser to chatgpt.com and report what renders."""
import json
import time

from playwright.sync_api import sync_playwright

profile = "/workspace/agentmason-am020/private/browser-profile"
with sync_playwright() as p:
    ctx = p.chromium.launch_persistent_context(
        profile,
        executable_path="/usr/lib/chromium/chromium",
        headless=False,
        args=["--no-sandbox", "--disable-dev-shm-usage"],
        viewport={"width": 1400, "height": 950},
        locale="en-US",
    )
    page = ctx.pages[0] if ctx.pages else ctx.new_page()
    started = time.time()
    try:
        resp = page.goto("https://chatgpt.com/", wait_until="domcontentloaded", timeout=60000)
        print(json.dumps({"goto": "ok", "status": resp.status if resp else None,
                          "ms": int((time.time() - started) * 1000)}))
    except Exception as error:
        print(json.dumps({"goto": "FAILED", "error": type(error).__name__,
                          "message": str(error)[:200],
                          "ms": int((time.time() - started) * 1000)}))
    for wait in (5, 15, 30):
        time.sleep(wait if wait == 5 else 10)
        info = page.evaluate("""() => ({
          url: location.href.slice(0, 60),
          title: (document.title || '').slice(0, 40),
          bodyLen: (document.body.innerText || '').length,
          composer: !!document.querySelector('#prompt-textarea, .ProseMirror')
        })""")
        info["at"] = int(time.time() - started)
        print(json.dumps(info))
    page.screenshot(path="/tmp/probe-page.png")
    ctx.close()
