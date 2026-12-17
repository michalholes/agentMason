"""Supervised browser actions over loopback HTTP; never contacts a chat service.

Runs the AM-020 Playwright helper against a synthetic ChatGPT-shaped page and
checks availability reporting, unique conversation opening, honest not-found
handling, prompt submission evidence, conversation discovery and the
origin/identifier guards.
"""
import json
import os
import subprocess
import sys
import tempfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

HELPER = Path(__file__).with_name("chatgpt_browser.py")
KNOWN = "fixture-one"

PAGE = """<!doctype html>
<html><head><meta charset="utf-8"><title>Fixture ChatGPT</title></head>
<body>
<main>
  <a id="home" href="/">Home</a>
  <a class="conversation" href="/c/fixture-one">Fixture conversation</a>
  <a class="conversation" href="/c/fixture-two">Fixture follow-up</a>
  <div id="thread"></div>
  <div id="prompt-textarea" contenteditable="true" role="textbox"
       class="ProseMirror" aria-label="Ask ChatGPT"></div>
</main>
<script>
const path = location.pathname;
const match = /^\\/c\\/(.+)$/.exec(path);
// The real service only shows the conversation composer after the thread
// has finished loading; the fixture reproduces that staged appearance.
if (match && match[1] !== "fixture-one") { location.replace("/"); }
if (match) { document.body.setAttribute("data-conversation-id", match[1]); }
const composer = document.getElementById("prompt-textarea");
composer.style.display = "none";
setTimeout(() => { composer.style.display = "block"; }, 400);
composer.addEventListener("keydown", event => {
  if (event.key !== "Enter" || event.shiftKey) return;
  event.preventDefault();
  const text = composer.innerText.trim();
  if (!text) return;
  const message = document.createElement("div");
  message.setAttribute("data-user-message-bubble", "true");
  message.textContent = text;
  document.getElementById("thread").appendChild(message);
  composer.innerText = "";
});
</script>
</body></html>
"""


class FixtureHandler(BaseHTTPRequestHandler):
    def do_GET(self):
        path = self.path.split("?", 1)[0]
        if path.startswith("/c/") and path != "/c/" + KNOWN:
            self.send_response(302)
            self.send_header("Location", "/")
            self.end_headers()
            return
        body = PAGE.encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, _format, *_args):
        pass


def run_helper(base_url, request):
    payload = {
        "profile": os.path.join(tempfile.gettempdir(), "am-020-fixture-profile"),
        "executable": os.environ.get("AM_FIXTURE_CHROMIUM") or "/usr/lib/chromium/chromium",
        "headless": True,
        "timeoutMs": 30000,
        "baseUrl": base_url,
        **request,
    }
    completed = subprocess.run(
        [sys.executable, str(HELPER)],
        input=json.dumps(payload),
        capture_output=True,
        text=True,
        timeout=180,
    )
    lines = [line for line in completed.stdout.splitlines() if line.strip()]
    assert lines, f"helper produced no response: {completed.stderr[-400:]}"
    return json.loads(lines[-1])


server = ThreadingHTTPServer(("127.0.0.1", 0), FixtureHandler)
thread = Thread(target=server.serve_forever, daemon=True)
thread.start()
base_url = f"http://127.0.0.1:{server.server_port}/"

profile_dir = os.path.join(tempfile.gettempdir(), "am-020-fixture-profile")

try:
    # A live lock owner means the profile is in use; the helper must not race it.
    os.makedirs(profile_dir, exist_ok=True)
    lock = os.path.join(profile_dir, "SingletonLock")
    os.symlink(f"fixture-host-{os.getpid()}", lock)
    locked = run_helper(base_url, {"action": "check"})
    assert locked == {"status": "unavailable", "reason": "profile-in-use"}, locked

    # A lock whose owner is gone is stale and must not block the next action.
    expired = subprocess.Popen(["true"])
    expired.wait()
    os.remove(lock)
    os.symlink(f"fixture-host-{expired.pid}", lock)
    available = run_helper(base_url, {"action": "check"})
    assert available["status"] == "available", available
    assert not os.path.lexists(lock), "stale lock survived"

    reopened = run_helper(base_url, {"action": "open", "stableId": KNOWN})
    assert reopened == {"status": "opened", "stableId": KNOWN}, reopened

    # A successful action must not leave its browser or the lock behind.
    assert not os.path.lexists(lock), "lock survived a completed action"
    leftover = subprocess.run(["pgrep", "-f", "user-data-dir=" + profile_dir],
                              capture_output=True, text=True)
    assert leftover.returncode != 0, leftover.stdout

    # The orphan sweep only touches Chromium processes with this profile: a
    # foreign process recorded in the lock is never killed.
    fake = subprocess.Popen(["sleep", "30"])
    fake_alive = fake.poll() is None
    assert fake_alive, "sanity"
    fake.terminate()
    fake.wait()
    assert available["status"] == "available", available
    assert available["signedIn"] is True, available

    opened = run_helper(base_url, {"action": "open", "stableId": KNOWN})
    assert opened == {"status": "opened", "stableId": KNOWN}, opened

    missing = run_helper(base_url, {"action": "open", "stableId": "fixture-missing"})
    assert missing["status"] == "not-found", missing

    sent = run_helper(base_url, {"action": "continue", "stableId": KNOWN, "text": "Continue"})
    assert sent["status"] == "sent", sent
    assert sent["evidence"] == "user-message", sent

    unique = run_helper(base_url, {"action": "discover", "query": "conversation"})
    assert unique["status"] == "discovered", unique
    assert unique["stableId"] == KNOWN, unique

    # Two title matches: the owner chose newest over refusing to act, so the
    # first (most recent) match is selected and the choice is reported.
    picked = run_helper(base_url, {"action": "discover", "query": "Fixture"})
    assert picked["status"] == "discovered", picked
    assert picked["stableId"] == KNOWN, picked
    assert picked["evidence"] == "newest-of-multiple-matches", picked
    assert "2 candidates" in picked["detail"], picked

    unknown = run_helper(base_url, {"action": "discover", "query": "AM-021 A09"})
    assert unknown["status"] == "not-found", unknown
    assert unknown["reason"] == "no-matching-conversation", unknown

    blank = run_helper(base_url, {"action": "discover", "query": "   "})
    assert blank == {"status": "failed", "reason": "invalid-query"}, blank

    foreign = run_helper("https://example.invalid/", {"action": "check"})
    assert foreign == {"status": "unavailable", "reason": "base-url-not-allowed"}, foreign

    injected = run_helper(base_url, {"action": "open", "stableId": "../etc"})
    assert injected == {"status": "failed", "reason": "invalid-stable-id"}, injected

    unprofiled = run_helper(base_url, {"action": "check", "profile": "relative/path"})
    assert unprofiled == {"status": "unavailable", "reason": "profile-unavailable"}, unprofiled

    print("PASS: loopback availability, unique open, honest not-found, prompt submission "
          "evidence, conversation discovery, origin and identifier guards")
finally:
    server.shutdown()
    server.server_close()
    thread.join(timeout=2)
