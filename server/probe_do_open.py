#!/usr/bin/env python3
"""Read-only: call the helper's own do_open in-process to isolate the failure."""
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
    deadline = time.time() + 180
    started = time.time()
    outcome = helper.do_open(page, helper.CHATGPT_ORIGIN, stable, deadline, 120)
    print(json.dumps({**outcome, "stableId": "<masked>" if "stableId" in outcome else None,
                      "ms": int((time.time() - started) * 1000)}, default=str))
    ctx.close()
