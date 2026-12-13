#!/usr/bin/env python3
"""Read-only: mirror run() exactly, but wrap thread_loaded to expose errors."""
import importlib.util
import json
import sys
import time

spec = importlib.util.spec_from_file_location(
    "chatgpt_browser", "/workspace/agentmason-am020/current/server/chatgpt_browser.py")
helper = importlib.util.module_from_spec(spec)
spec.loader.exec_module(helper)

errors = []
original = helper.thread_loaded
def instrumented(page):
    try:
        count = page.locator(helper.USER_MESSAGE).count()
        composer = helper.visible_composer(page) is not None
        return {"bubbles": count, "composer": composer}
    except Exception as error:
        errors.append(type(error).__name__ + ": " + str(error)[:200])
        return {"error": type(error).__name__}

STATE = "/workspace/agentmason-am020/private/state.json"
stable = json.load(open(STATE, encoding="utf-8"))["identities"]["AgentMason/AM-021/A09"]["stableId"]

from playwright.sync_api import sync_playwright

with sync_playwright() as playwright:
    context = playwright.chromium.launch_persistent_context(
        "/workspace/agentmason-am020/private/browser-profile",
        executable_path="/usr/lib/chromium/chromium",
        headless=False,
        args=["--no-sandbox", "--disable-dev-shm-usage"],
        viewport={"width": 1400, "height": 950},
        locale="en-US",
    )
    try:
        page = context.pages[0] if context.pages else context.new_page()
        deadline = time.time() + 180
        started = time.time()
        helper.goto(page, helper.CHATGPT_ORIGIN + "c/" + stable, deadline)
        state = helper.wait_state(page, 30, 120, deadline)
        print(json.dumps({"state": state, "gotoStateMs": int((time.time() - started) * 1000)}))
        for cycle in range(24):
            info = instrumented(page)
            info.update({"cycle": cycle, "ms": int((time.time() - started) * 1000),
                         "url": (page.url or "").split("?")[0].replace(stable, "<id>"),
                         "state": helper.page_state(page)})
            print(json.dumps(info))
            if (isinstance(info.get("bubbles"), int) and info["bubbles"] > 0) or info.get("composer"):
                print(json.dumps({"result": "thread-loaded"}))
                break
            page.wait_for_timeout(1000)
        if errors:
            print(json.dumps({"capturedErrors": errors[:5]}))
    finally:
        context.close()
