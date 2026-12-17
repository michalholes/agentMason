#!/usr/bin/env python3
"""Read-only step-through of the helper's own open logic on the failing conversation."""
import importlib.util
import json
import sys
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
    deadline = time.time() + 180
    helper.goto(page, helper.CHATGPT_ORIGIN + "c/" + stable, deadline)
    for step in range(8):
        state = helper.page_state(page)
        print(json.dumps({
            "step": step,
            "url": (page.url or "").split("?")[0].replace(stable, "<id>"),
            "state": state,
            "userBubbles": page.locator(helper.USER_MESSAGE).count(),
            "loadedComposer": helper.visible_composer(page) is not None,
            "shellComposer": helper.visible_composer(page, helper.COMPOSER) is not None,
        }))
        if helper.conversation_loaded(page, stable):
            print(json.dumps({"step": step, "loaded": True}))
            break
        page.wait_for_timeout(8000)
    ctx.close()
