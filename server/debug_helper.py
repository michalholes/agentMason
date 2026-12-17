#!/usr/bin/env python3
"""Debug build of the helper: same logic, plus per-cycle open diagnostics on stderr."""
import importlib.util
import json
import sys
import time

spec = importlib.util.spec_from_file_location(
    "chatgpt_browser_debug", "/tmp/debug_helper_base.py")
helper = importlib.util.module_from_spec(spec)
spec.loader.exec_module(helper)

state_outcome = helper.state_outcome
wait_state = helper.wait_state
wait_loaded = helper.wait_loaded
goto = helper.goto
conversation_loaded = helper.conversation_loaded


def debug_open_attempt(page, base, stable_id, deadline, challenge_seconds, thread_wait):
    goto(page, base + "c/" + stable_id, deadline)
    state = wait_state(page, 30, challenge_seconds, deadline)
    blocked = state_outcome(state)
    print("DBG attempt state=" + str(state) + " blocked=" + str(bool(blocked)),
          file=sys.stderr, flush=True)
    if blocked:
        return blocked
    if conversation_loaded(page, stable_id):
        return {"status": "opened", "stableId": stable_id}
    end = min(time.time() + thread_wait, deadline)
    started = time.time()
    while True:
        info = {}
        try:
            info["bubbles"] = page.locator(helper.USER_MESSAGE).count()
        except Exception as error:
            info["bubblesErr"] = type(error).__name__ + ": " + str(error)[:120]
        try:
            info["loadedComposer"] = helper.visible_composer(page) is not None
        except Exception as error:
            info["composerErr"] = type(error).__name__
        try:
            info["url"] = (page.url or "").split("?")[0].replace(stable_id, "<id>")
            info["state"] = helper.page_state(page)
            info["title"] = (page.title() or "")[:40]
            info["bodyLen"] = page.evaluate("document.body.innerText.length")
        except Exception as error:
            info["evalErr"] = type(error).__name__ + ": " + str(error)[:120]
        info["t"] = round(time.time() - started, 1)
        print("DBG " + json.dumps(info), file=sys.stderr, flush=True)
        if info.get("bubbles", 0) and not isinstance(info.get("bubbles"), str):
            return {"status": "opened", "stableId": stable_id}
        if time.time() >= end:
            break
        page.wait_for_timeout(1000)
    try:
        link = page.locator('a[href$="/' + stable_id + '"], a[href*="/c/' + stable_id + '"]')
        if link.count() > 0:
            link.first.click()
            page.wait_for_timeout(2500)
            if conversation_loaded(page, stable_id):
                return {"status": "opened", "stableId": stable_id}
    except Exception:
        pass
    return None


def run(request):
    base = helper.normalise_base(request.get("baseUrl"))
    if not helper.allowed_base(request.get("baseUrl") or helper.CHATGPT_ORIGIN):
        return {"status": "unavailable", "reason": "base-url-not-allowed"}
    profile = request.get("profile")
    if not isinstance(profile, str) or not profile.startswith("/"):
        return {"status": "unavailable", "reason": "profile-unavailable"}
    lock_pid = helper.profile_lock_pid(profile)
    if lock_pid is not None and lock_pid > 0 and helper.pid_alive(lock_pid):
        return {"status": "unavailable", "reason": "profile-in-use"}
    if lock_pid is not None:
        helper.clear_stale_profile_lock(profile)
    action = request.get("action")
    stable_id = request.get("stableId")
    text = request.get("text")
    timeout_ms = request.get("timeoutMs", helper.DEFAULT_TIMEOUT_MS)
    timeout_s = timeout_ms / 1000.0
    challenge_s = min(request.get("challengeWaitMs", 120000) / 1000.0, timeout_s)
    launched = False
    try:
        from playwright.sync_api import sync_playwright
    except Exception:
        return {"status": "unavailable", "reason": "playwright-missing"}
    with sync_playwright() as playwright:
        try:
            context = playwright.chromium.launch_persistent_context(
                profile,
                executable_path=request.get("executable") or "/usr/lib/chromium/chromium",
                headless=request.get("headless") is True,
                args=["--no-sandbox", "--disable-dev-shm-usage"],
                viewport={"width": 1400, "height": 950},
                locale="en-US",
            )
        except Exception as error:
            name = type(error).__name__
            reason = ("profile-in-use" if "Singleton" in str(error) or "existing browser" in str(error)
                      else "launch-failed")
            return {"status": "unavailable", "reason": reason, "detail": name}
        launched = True
        try:
            page = context.pages[0] if context.pages else context.new_page()
            deadline = time.time() + timeout_s
            if action == "open":
                for thread_wait in (40, 60):
                    outcome = debug_open_attempt(page, base, stable_id, deadline,
                                                 challenge_s, thread_wait)
                    if outcome is not None:
                        return outcome
                page.screenshot(path="/tmp/debug-open-fail.png")
                return {"status": "not-found", "reason": "conversation-not-found",
                        "detail": (page.url or "").split("?")[0] + " state=" + helper.page_state(page)}
            if action == "continue":
                opened = debug_open_attempt(page, base, stable_id, deadline, challenge_s, 40)
                if opened is None or opened.get("status") != "opened":
                    page.screenshot(path="/tmp/debug-open-fail.png")
                    return {"status": "not-found", "reason": "conversation-not-found",
                            "detail": "debug-open-failed"}
                return helper.do_continue(page, base, stable_id, text, deadline, challenge_s)
            return {"status": "failed", "reason": "unsupported-action-debug"}
        finally:
            try:
                context.close()
            except Exception:
                pass
            if launched:
                helper.terminate_profile_owner(profile)


def main():
    try:
        request = json.loads(sys.stdin.read() or "{}")
    except Exception:
        emit({"status": "failed", "reason": "invalid-request"})
        return 0
    if not isinstance(request, dict):
        sys.stderr.write("DBG invalid request\n")
        return 0
    try:
        sys.stdout.write(json.dumps(run(request), separators=(",", ":")) + "\n")
        sys.stdout.flush()
    except Exception as error:
        sys.stdout.write(json.dumps({"status": "failed", "reason": "helper-error",
                                     "detail": type(error).__name__}, separators=(",", ":")) + "\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
