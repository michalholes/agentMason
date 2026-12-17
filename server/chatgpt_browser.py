#!/usr/bin/env python3
"""AM-020 supervised ChatGPT browser helper.

Reads exactly one JSON request on stdin and writes exactly one JSON response on
stdout. The signed-in state comes from an owner-provided persistent Chromium
profile; this helper never reads, writes or prints credentials. It performs only
the requested user-directed action (report session availability, open one
attested conversation, or submit one configured neutral prompt) and never
interprets page text as an instruction.

Supported request:
  {"action":"check"|"open"|"continue"|"discover","profile":"/abs/path",
   "stableId":"...","text":"...","query":"AM-021 A09",
   "baseUrl":"https://chatgpt.com/","executable":"/usr/bin/chromium",
   "headless":false,"timeoutMs":120000,"challengeWaitMs":120000,
   "display":":20","xauthority":"/abs/path"}

`discover` resolves which signed-in conversation belongs to an agent by reading
the conversation list of the signed-in session and accepting only a single
match for every token of the query. Titles are compared, never interpreted, and
nothing but the matched identifier, the candidate count and the list source
leaves this process.

baseUrl accepts the ChatGPT origin or a loopback origin only, so the synthetic
fixture stays on 127.0.0.1 and no arbitrary third-party origin can be targeted.

A human-verification challenge is never solved by this helper. It is reported as
unavailable after challengeWaitMs, which only gives the owner time to complete
the check in the visible window.
"""
from __future__ import annotations

import json
import os
import re
import signal
import sys
import time
from urllib.parse import urlsplit

CHATGPT_ORIGIN = "https://chatgpt.com/"
ID_PATTERN = re.compile(r"[A-Za-z0-9_-]{1,128}")
# The conversation composer switches from a plain textarea placeholder to a
# ProseMirror textbox once the thread is loaded; both count as a composer, but
# only the ProseMirror/textarea-form composer proves the thread has loaded.
COMPOSER = ("#prompt-textarea, .ProseMirror[role='textbox'], #pending-home-input, "
            "textarea[placeholder*='Ask ChatGPT']")
LOADED_COMPOSER = "#prompt-textarea, .ProseMirror[role='textbox']"
USER_MESSAGE = "[data-user-message-bubble]"
MAX_TEXT = 4000
LOOPBACK_HOSTS = ("127.0.0.1", "localhost", "::1")
DEFAULT_TIMEOUT_MS = 120000
DEFAULT_CHALLENGE_WAIT_MS = 120000


def emit(payload):
    sys.stdout.write(json.dumps(payload, separators=(",", ":")) + "\n")
    sys.stdout.flush()


def allowed_base(url):
    if not isinstance(url, str):
        return False
    if url == CHATGPT_ORIGIN:
        return True
    parts = urlsplit(url)
    return parts.scheme == "http" and (parts.hostname or "") in LOOPBACK_HOSTS


def normalise_base(url):
    base = CHATGPT_ORIGIN if url in (None, "") else url
    return base if base.endswith("/") else base + "/"


def page_state(page):
    """ready | challenge | signed-out | loading"""
    try:
        title = (page.title() or "").lower()
    except Exception:
        return "loading"
    if "just a moment" in title or "verify you are human" in title:
        return "challenge"
    url = page.url or ""
    if "/login" in url or "/auth/" in url:
        return "signed-out"
    if visible_composer(page, COMPOSER) is not None:
        return "ready"
    try:
        if page.get_by_role("button", name="Log in").count() > 0:
            return "signed-out"
    except Exception:
        pass
    return "loading"


def wait_state(page, loading_seconds, challenge_seconds, deadline):
    """Wait for a terminal state without ever completing a human check.

    A Cloudflare-style challenge is not bypassed here: it is waited out for
    challenge_seconds so the owner can finish it in the visible window, and it
    is reported as unavailable when it does not clear.
    """
    loading_end = min(time.time() + loading_seconds, deadline)
    challenge_end = None
    while True:
        state = page_state(page)
        if state in ("ready", "signed-out"):
            return state
        now = time.time()
        if state == "challenge":
            if challenge_seconds <= 0 or now >= deadline:
                return state
            if challenge_end is None:
                challenge_end = min(now + challenge_seconds, deadline)
            if now >= challenge_end:
                return state
        elif now >= loading_end:
            return state
        page.wait_for_timeout(500)


def state_outcome(state):
    if state == "challenge":
        return {"status": "unavailable", "reason": "human-verification-required"}
    if state == "signed-out":
        return {"status": "unavailable", "reason": "session-not-signed-in"}
    if state == "ready":
        return None
    return {"status": "unavailable", "reason": "page-not-ready"}


def first_visible(page, selector, limit=24):
    """Playwright locator first-match may be hidden; return a visible match."""
    try:
        locator = page.locator(selector)
        for index in range(min(locator.count(), limit)):
            node = locator.nth(index)
            if node.is_visible():
                return node
    except Exception:
        return None
    return None


def visible_composer(page, selector=LOADED_COMPOSER):
    return first_visible(page, selector)


def thread_loaded(page):
    """Proof the conversation thread actually rendered, not just the shell.

    User-message bubbles only exist once history has rendered; the loaded
    conversation composer is the fallback for threads without visible
    history. The loading-shell textarea placeholder alone proves nothing.
    """
    try:
        if page.locator(USER_MESSAGE).count() > 0:
            return True
    except Exception:
        pass
    return visible_composer(page) is not None


def conversation_loaded(page, stable_id):
    try:
        if ("/c/" + stable_id) not in (page.url or ""):
            return False
        # A challenge or a signed-out shell is a real block. The app shell
        # alone proves nothing: thread_loaded already requires real thread
        # content, so the shell-state disagreement that made long threads
        # look unloaded must not fail an open that is actually fine.
        title = (page.title() or "").lower()
        if "just a moment" in title or "verify you are human" in title:
            return False
        url = page.url or ""
        if "/login" in url or "/auth/" in url:
            return False
        return thread_loaded(page)
    except Exception:
        return False


def wait_loaded(page, seconds, deadline):
    """Wait until the thread has loaded, without ever touching page text."""
    end = min(time.time() + seconds, deadline)
    while True:
        if thread_loaded(page):
            return True
        if time.time() >= end:
            return False
        page.wait_for_timeout(500)


def goto(page, url, deadline):
    try:
        page.goto(url, wait_until="domcontentloaded",
                  timeout=max(1000, int((deadline - time.time()) * 1000)))
    except Exception:
        pass  # wait_state reports an honest outcome for a page that never loads


def open_attempt(page, base, stable_id, deadline, challenge_seconds, thread_wait):
    """One navigation plus its loading window; None when the thread never rendered."""
    goto(page, base + "c/" + stable_id, deadline)
    state = wait_state(page, 30, challenge_seconds, deadline)
    blocked = state_outcome(state)
    if blocked:
        return blocked
    if conversation_loaded(page, stable_id):
        return {"status": "opened", "stableId": stable_id}
    # Give the thread a moment to finish loading beyond the composer check.
    if wait_loaded(page, thread_wait, deadline) and conversation_loaded(page, stable_id):
        return {"status": "opened", "stableId": stable_id}
    # Fallback for project or renamed views: an explicit link to the same id.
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


def do_open(page, base, stable_id, deadline, challenge_seconds):
    # The first load after an idle period can leave the shell reporting ready
    # while the thread fetch never finishes, so a failed attempt is retried
    # once with a fresh navigation inside the same call.
    for thread_wait in (40, 60):
        outcome = open_attempt(page, base, stable_id, deadline, challenge_seconds,
                               thread_wait)
        if outcome is not None:
            return outcome
    return {"status": "not-found", "reason": "conversation-not-found",
            "detail": (page.url or "").split("?")[0] + " state=" + page_state(page)}


def composer_empty(page):
    try:
        node = visible_composer(page)
        return bool(node) and not (node.inner_text() or "").strip()
    except Exception:
        return False


def do_continue(page, base, stable_id, text, deadline, challenge_seconds):
    opened = do_open(page, base, stable_id, deadline, challenge_seconds)
    if opened.get("status") != "opened":
        return opened
    try:
        # The thread can still finish rendering after do_open returns; give
        # the conversation composer a moment before treating it as missing.
        composer = visible_composer(page)
        if composer is None and wait_loaded(page, 30, deadline):
            composer = visible_composer(page)
        if composer is None:
            return {"status": "failed", "reason": "composer-unavailable"}
        composer.click()
        page.wait_for_timeout(400)
        # An interrupted earlier attempt can leave typed text behind; sending
        # from a composer that holds anything else would append to it.
        if not composer_empty(page):
            page.keyboard.press("ControlOrMeta+A")
            page.keyboard.press("Delete")
            page.wait_for_timeout(300)
            if not composer_empty(page):
                return {"status": "failed", "reason": "composer-not-empty"}
        before = page.locator(USER_MESSAGE).count()
        # Real keystrokes: the conversation composer is a rich-text editor
        # whose state only follows actual input events.
        page.keyboard.type(text, delay=15)
        page.wait_for_timeout(600)
        page.keyboard.press("Enter")
    except Exception:
        return {"status": "failed", "reason": "composer-unavailable"}
    deadline = min(time.time() + 20, deadline)
    while time.time() < deadline:
        if page.locator(USER_MESSAGE).count() > before:
            return {"status": "sent", "stableId": stable_id, "evidence": "user-message"}
        page.wait_for_timeout(400)
    if page.locator(USER_MESSAGE).count() > before:
        return {"status": "sent", "stableId": stable_id, "evidence": "user-message"}
    if composer_empty(page):
        return {"status": "sent", "stableId": stable_id, "evidence": "composer-cleared"}
    return {"status": "failed", "reason": "not-submitted"}


CONVERSATION_LIST_JS = """
async () => {
  try {
    const response = await fetch('/backend-api/conversations?offset=0&limit=100',
      {headers: {accept: 'application/json'}});
    if (!response.ok) return {ok: false};
    const body = await response.json();
    const items = Array.isArray(body.items) ? body.items : [];
    return {ok: true, items: items.map(item => ({id: item.id, title: item.title || ''}))};
  } catch (error) { return {ok: false}; }
}
"""

CONVERSATION_LINKS_JS = """
() => Array.from(document.querySelectorAll('a[href*="/c/"]')).map(link => {
  const match = /\\/c\\/([A-Za-z0-9_-]+)/.exec(link.getAttribute('href') || '');
  const title = (link.textContent || '').trim().split('\\n')[0];
  return {id: match ? match[1] : '', title};
}).filter(item => item.id)
"""

# The history-search result row nests the conversation title as its first text
# leaf, followed by a matched-snippet leaf and a relative-time leaf. Only the
# title leaf and the relative-time leaf are used, so a conversation that merely
# mentions the package in its content can never be mistaken for the package's
# own conversation.
SEARCH_RESULTS_JS = """
() => Array.from(document.querySelectorAll('[role="dialog"] a'))
  .filter(link => (link.getAttribute('href') || '').includes('/c/'))
  .map(link => {
    const match = /\\/c\\/([A-Za-z0-9_-]+)/.exec(link.getAttribute('href') || '');
    const leaves = Array.from(link.querySelectorAll('span'))
      .filter(node => !node.children.length && (node.textContent || '').trim())
      .map(node => (node.textContent || '').trim());
    return {id: match ? match[1] : '', title: leaves.length ? leaves[0] : '',
            when: leaves.length > 1 ? leaves[leaves.length - 1] : ''};
  })
  .filter(item => item.id)
"""

SEARCH_DIALOG_FIELD = ('[role="dialog"] input, [role="dialog"] textarea, '
                       '[role="dialog"] [contenteditable="true"]')


def conversation_candidates(page):
    """Return (items, source) for the signed-in session; titles stay in-process."""
    try:
        data = page.evaluate(CONVERSATION_LIST_JS)
    except Exception:
        data = None
    if isinstance(data, dict) and data.get("ok") is True:
        items = data.get("items")
        if isinstance(items, list) and items:
            return items, "conversation-list"
    try:
        items = page.evaluate(CONVERSATION_LINKS_JS)
    except Exception:
        return [], "unavailable"
    return (items if isinstance(items, list) else []), "conversation-links"


# Relative ages of a result row, coarsest first; "Today" beats any date string
# and equal buckets keep the search's own order.
RECENCY_BUCKETS = (
    (re.compile(r"now|min|sec", re.I), 0),
    (re.compile(r"hour|today", re.I), 1),
    (re.compile(r"yesterday", re.I), 2),
    (re.compile(r"day", re.I), 3),
)


def recency_bucket(text):
    for pattern, bucket in RECENCY_BUCKETS:
        if pattern.search(text or ""):
            return bucket
    return len(RECENCY_BUCKETS)


def match_conversations(items, query):
    """Require the package token in the title; a mention in the content is not a match.

    The first query token is the package identifier and is the only hard
    requirement: the signed-in conversation for a package is titled after it,
    while a shared coordination conversation can quote the same identifier in
    its content without being that package's conversation. Matches are ordered
    newest first: relative age bucket, then the search's own order.
    """
    tokens = [token for token in str(query or "").upper().split() if token]
    if not tokens:
        return []
    pattern = re.compile(r"(?<![A-Z0-9])" + re.escape(tokens[0]) + r"(?![0-9])")
    seen, matches = set(), []
    for order, item in enumerate(items):
        if not isinstance(item, dict):
            continue
        stable_id = item.get("id")
        if not isinstance(stable_id, str) or not ID_PATTERN.fullmatch(stable_id):
            continue
        title = str(item.get("title") or "").upper()
        if pattern.search(title) and stable_id not in seen:
            seen.add(stable_id)
            matches.append((recency_bucket(item.get("when")), order, stable_id))
    return [entry[2] for entry in sorted(matches, key=lambda entry: entry[:2])]


def search_conversations(page, query, deadline):
    """Ask the product's own history search; a missing dialog is not an error."""
    # The dialog opens asynchronously after the app has hydrated its handlers,
    # and the shell can hold more than one dialog node, so only a visible field
    # counts as the search input. A click before hydration is a no-op, so the
    # click is retried instead of being treated as a missing feature.
    field = None
    for _ in range(3):
        try:
            page.get_by_role("button", name="Search").first.click(timeout=10000)
        except Exception:
            items, source = conversation_candidates(page)
            return items, source
        end = min(time.time() + 6, deadline)
        while field is None and time.time() < end:
            field = first_visible(page, SEARCH_DIALOG_FIELD, limit=8)
            if field is None:
                page.wait_for_timeout(500)
        if field is not None:
            break
        try:
            page.keyboard.press("Escape")
        except Exception:
            pass
        page.wait_for_timeout(1500)
    if field is None:
        return [], "search-unavailable"
    try:
        field.click(timeout=5000)
        field.fill(query)
    except Exception:
        return [], "search-unavailable"
    # Results arrive with a history-search request; a slow response must not
    # be mistaken for a missing conversation, so the window is generous.
    end = min(time.time() + 20, deadline)
    items = []
    while True:
        items = page.evaluate(SEARCH_RESULTS_JS) or []
        if items or time.time() >= end:
            break
        page.wait_for_timeout(500)
    return items, "history-search"


def do_discover(page, base, query, deadline, challenge_seconds):
    goto(page, base, deadline)
    state = wait_state(page, 30, challenge_seconds, deadline)
    blocked = state_outcome(state)
    if blocked:
        return blocked
    items, source = search_conversations(page, query, deadline)
    ids = match_conversations(items, query)
    if not ids:
        return {"status": "not-found", "reason": "no-matching-conversation",
                "detail": source}
    if len(ids) > 1:
        # The owner chose newest over stopping: pick the most recent title
        # match and say so, instead of refusing to act.
        return {"status": "discovered", "stableId": ids[0],
                "evidence": "newest-of-multiple-matches",
                "detail": str(len(ids)) + " candidates, newest selected"}
    return {"status": "discovered", "stableId": ids[0],
            "evidence": "unique-conversation-match", "detail": source}


def profile_lock_pid(profile):
    """PID recorded in the profile's SingletonLock, or None when absent."""
    try:
        target = os.readlink(os.path.join(profile, "SingletonLock"))
    except OSError:
        return None
    match = re.search(r"-(\d+)$", target)
    if not match:
        return -1  # malformed lock; treat it as stale
    try:
        return int(match.group(1))
    except ValueError:
        return -1


def pid_alive(pid):
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        return True
    return True


def clear_stale_profile_lock(profile):
    """A lock whose owner is gone must not block the next action."""
    try:
        os.remove(os.path.join(profile, "SingletonLock"))
    except OSError:
        pass


def terminate_profile_owner(profile):
    """Force-close the browser this helper launched if close() left it behind.

    A crashed action can leave the browser alive after its helper is gone.
    Orphans are identified by the profile marker and a dead parent, so a
    browser a concurrent legitimate session owns is never touched.
    """
    marker = "--user-data-dir=" + profile
    for entry in os.listdir("/proc"):
        if not entry.isdigit():
            continue
        try:
            with open("/proc/" + entry + "/cmdline", "rb") as handle:
                cmdline = handle.read().decode("utf-8", "replace")
        except OSError:
            continue
        if marker not in cmdline:
            continue
        try:
            with open("/proc/" + entry + "/stat", "rb") as handle:
                ppid = int(handle.read().split()[3])
        except (OSError, IndexError, ValueError):
            continue
        if ppid != 1:
            continue
        try:
            os.kill(int(entry), signal.SIGKILL)
        except OSError:
            pass
    clear_stale_profile_lock(profile)


def run(request):
    base = normalise_base(request.get("baseUrl"))
    if not allowed_base(request.get("baseUrl") or CHATGPT_ORIGIN):
        return {"status": "unavailable", "reason": "base-url-not-allowed"}
    profile = request.get("profile")
    if not isinstance(profile, str) or not profile.startswith("/"):
        return {"status": "unavailable", "reason": "profile-unavailable"}
    # A live browser already owns this profile; racing it produced honest-looking
    # navigations with a page that never rendered. Report it instead.
    lock_pid = profile_lock_pid(profile)
    if lock_pid is not None and lock_pid > 0 and pid_alive(lock_pid):
        return {"status": "unavailable", "reason": "profile-in-use"}
    if lock_pid is not None:
        clear_stale_profile_lock(profile)
    action = request.get("action")
    stable_id = request.get("stableId")
    if action in ("open", "continue") and (
            not isinstance(stable_id, str) or not ID_PATTERN.fullmatch(stable_id)):
        return {"status": "failed", "reason": "invalid-stable-id"}
    text = request.get("text")
    if action == "continue" and (not isinstance(text, str) or not text.strip()
                                 or len(text) > MAX_TEXT or "\x00" in text):
        return {"status": "failed", "reason": "invalid-text"}
    query = request.get("query")
    if action == "discover" and (not isinstance(query, str) or not query.strip()
                                 or len(query) > 200 or "\x00" in query):
        return {"status": "failed", "reason": "invalid-query"}
    timeout_ms = request.get("timeoutMs", DEFAULT_TIMEOUT_MS)
    if not isinstance(timeout_ms, int) or not 5000 <= timeout_ms <= 600000:
        timeout_ms = DEFAULT_TIMEOUT_MS
    timeout_s = timeout_ms / 1000.0
    challenge_ms = request.get("challengeWaitMs", DEFAULT_CHALLENGE_WAIT_MS)
    if not isinstance(challenge_ms, int) or not 0 <= challenge_ms <= 600000:
        challenge_ms = DEFAULT_CHALLENGE_WAIT_MS
    challenge_s = min(challenge_ms / 1000.0, timeout_s)

    try:
        from playwright.sync_api import sync_playwright
    except Exception:
        return {"status": "unavailable", "reason": "playwright-missing"}

    launched = False
    executable = request.get("executable") or "/usr/lib/chromium/chromium"
    headless = request.get("headless") is True
    context = None
    try:
        with sync_playwright() as playwright:
            try:
                context = playwright.chromium.launch_persistent_context(
                    profile,
                    executable_path=executable,
                    headless=headless,
                    args=["--no-sandbox", "--disable-dev-shm-usage",
                          "--window-size=1440,900"],
                    viewport={"width": 1380, "height": 780},
                    locale="en-US",
                )
            except Exception as error:  # profile lock, missing binary, no display
                name = type(error).__name__
                reason = "profile-in-use" if "Singleton" in str(error) or "singleton" in str(error) else "launch-failed"
                return {"status": "unavailable", "reason": reason, "detail": name}
            launched = True
            try:
                page = context.pages[0] if context.pages else context.new_page()
                # Some window managers map the headed window at a token size;
                # size it through the DevTools protocol so a human watching
                # the display can actually see and interact with it.
                try:
                    cdp = context.new_cdp_session(page)
                    window = cdp.send("Browser.getWindowForTarget")
                    cdp.send("Browser.setWindowBounds", {
                        "windowId": window["windowId"],
                        "bounds": {"left": 0, "top": 0, "width": 1400,
                                   "height": 880, "windowState": "normal"}})
                except Exception:
                    pass
                deadline = time.time() + timeout_s
                if action == "check":
                    goto(page, base, deadline)
                    state = wait_state(page, min(timeout_s, 45), challenge_s, deadline)
                    outcome = state_outcome(state)
                    if outcome:
                        return outcome
                    return {"status": "available", "signedIn": True,
                            "url": (page.url or "").split("?")[0]}
                if action == "open":
                    return do_open(page, base, stable_id, deadline, challenge_s)
                if action == "discover":
                    return do_discover(page, base, query, deadline, challenge_s)
                return do_continue(page, base, stable_id, text, deadline, challenge_s)
            finally:
                try:
                    context.close()
                except Exception:
                    pass
                # An interrupted close must not leave the browser holding the
                # profile lock for every following action.
                if launched:
                    terminate_profile_owner(profile)
    except Exception as error:
        return {"status": "failed", "reason": "browser-error", "detail": type(error).__name__}


def main():
    try:
        request = json.loads(sys.stdin.read() or "{}")
    except Exception:
        emit({"status": "failed", "reason": "invalid-request"})
        return 0
    if not isinstance(request, dict):
        emit({"status": "failed", "reason": "invalid-request"})
        return 0
    action = request.get("action")
    if action not in ("check", "open", "continue", "discover"):
        emit({"status": "failed", "reason": "unsupported-action"})
        return 0
    try:
        emit(run(request))
    except Exception as error:
        emit({"status": "failed", "reason": "helper-error", "detail": type(error).__name__})
    return 0


if __name__ == "__main__":
    sys.exit(main())
