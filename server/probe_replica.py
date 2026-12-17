#!/usr/bin/env python3
"""Read-only: replicate open_attempt exactly, with per-cycle thread diagnostics."""
import importlib.util
import json
import time

spec = importlib.util.spec_from_file_location(
    "chatgpt_browser", "/workspace/agentmason-am020/current/server/chatgpt_browser.py")
helper = importlib.util.module_from_spec(spec)
spec.loader.exec_module(helper)

STATE = "/workspace/agentmason-am020/private/state.json"
stable = json.load(open(STATE, encoding="utf-8"))["identities"]["AgentMason/AM-021/A09"]["stableId"]

from playwright.sync_api import sync_playwright

with sync_playwright() as p:
    ctx = p.chromium.launch_persistent_context(
        "/workspace/agentmason-am020/private/browser-profile",
        executable_path="/usr/lib/chromium/chromium",
        headless=False,
        args=["--no-sandbox", "--disable-dev-shm-usage"],
        viewport={"width": 1400, "height": 950},
        locale="en-US",
    )
    page = ctx.pages[0] if ctx.pages else ctx.new_page()
    print(json.dumps({"pages": len(ctx.pages),
                      "pageUrls": [u.split("?")[0].replace(stable, "<id>") for u in
                                   [pg.url for pg in ctx.pages]]}))
    deadline = time.time() + 180
    for attempt, thread_wait in ((1, 40), (2, 60)):
        helper.goto(page, helper.CHATGPT_ORIGIN + "c/" + stable, deadline)
        state = helper.wait_state(page, 30, 120, deadline)
        blocked = helper.state_outcome(state)
        print(json.dumps({"attempt": attempt, "state": state,
                          "blocked": bool(blocked),
                          "url": (page.url or "").split("?")[0].replace(stable, "<id>")}))
        if blocked:
            break
        end = min(time.time() + thread_wait, deadline)
        cycle = 0
        while True:
            cycle += 1
            bubbles = page.locator(helper.USER_MESSAGE).count()
            loaded = helper.thread_loaded(page)
            if cycle % 8 == 1:
                print(json.dumps({"attempt": attempt, "cycle": cycle,
                                  "bubbles": bubbles, "threadLoaded": loaded,
                                  "elapsed": int(time.time() - (deadline - 180))}))
            if loaded:
                print(json.dumps({"attempt": attempt, "loaded": True}))
                break
            if time.time() >= end:
                print(json.dumps({"attempt": attempt, "loaded": False,
                                  "url": (page.url or "").split("?")[0].replace(stable, "<id>")}))
                break
            page.wait_for_timeout(500)
        if loaded:
            break
    ctx.close()
