#!/usr/bin/env python3
"""Read-only probe: what does the AM-021 conversation render after opening?"""
import json

from playwright.sync_api import sync_playwright

profile = "/workspace/agentmason-am020/private/browser-profile"
STATE = "/workspace/agentmason-am020/private/state.json"

stable = json.load(open(STATE, encoding="utf-8"))["identities"]["AgentMason/AM-021/A09"]["stableId"]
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
    page.goto("https://chatgpt.com/c/" + stable, wait_until="domcontentloaded", timeout=90000)
    for wait in (10, 25, 45, 70):
        page.wait_for_timeout((wait if wait == 10 else 15) * 1000 if wait != 10 else 10000)
        info = page.evaluate("""() => ({
          url: (location.pathname || '').slice(0, 60),
          userBubbles: document.querySelectorAll('[data-user-message-bubble]').length,
          promptTextarea: !!document.querySelector('#prompt-textarea'),
          prosemirror: document.querySelectorAll('.ProseMirror[role=\\'textbox\\']').length,
          pendingHome: !!document.querySelector('#pending-home-input'),
          askTextarea: !!document.querySelector("textarea[placeholder*='Ask ChatGPT']"),
          articles: document.querySelectorAll('article').length,
          streaming: !!document.querySelector('[data-testid="stop-button"]'),
          bodyLen: (document.body.innerText || '').length
        })""")
        print(json.dumps({"after_s": wait, **info}))
    page.screenshot(path="/tmp/probe-am021-thread.png")
    ctx.close()
