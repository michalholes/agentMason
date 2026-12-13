# AgentMason optional Pi service — development checkpoint

The standalone modules under this directory do not modify the extension or its continuation protocol. Node.js 18+; no hosted CI or mandatory paid service.

## Local verification

From the repository root run `node --test server/*.test.mjs`. Tests use fictional project identities and temporary local state files. They do not authenticate to ChatGPT or Telegram.

## Integration contract

- `openStore(path)`: one process per private inventory file; atomic snapshot replacement, reject invalid persisted schema. Back up the state file while the service is stopped.
- `ingestReport(store, report, receivedAt, config)`: explicitly configured report adapters only; deduplicates event IDs. Report fields: eventId, project, packageId, role, status, summary, nextStep. No report text is executed.
- `handleOwnerUpdate(store, update, config, adapters)`: accepts explicit private owner commands /status, /decisions, /check, /open PROJECT/PACKAGE/ROLE and /continue PROJECT/PACKAGE/ROLE. These commands are exposed by the optional single-cycle Telegram polling adapter; no bot credentials are bundled.
- `inventory`: fetches configured project queues through an injected read-only adapter; reported and authoritative statuses remain distinct.
- `assessWaiting`: informational candidate assessment only; not the existing extension's full eligibility gate. Never submits a message; `/continue` runs it before any adapter call and reports a refusal with its reasons instead of submitting.
- `assessSearch`: requires a supervisor-verified stable identity, not merely a title or a search hit. It stays the informational check for an owner attestation; `/open` accepts a resolved identity (owner-attested or uniquely discovered) and page text can never become an identity.
- `runUnattendedPass(store, config, adapters, now)`: the guarded unattended continuation behind the Telegram-triggered queue. Every agent that reports a waiting state is accepted, regardless of package status; the conversation is resolved from the agent key (owner attestation first, otherwise a unique discovery) and an ambiguous or missing conversation is reported, never sent. It reports `{processed, attempted, key, skipped}` so a drain can continue past a skipped agent.

## Supervised browser session

`browser.mjs` spawns `chatgpt_browser.py` for exactly one requested action per call over JSON on stdin/stdout. The child environment is an allowlist (`PATH`, `HOME`, `LANG`, `LC_ALL`, `TMPDIR`, `DISPLAY`, `XAUTHORITY`, plus `PYTHONPATH` from config): the Telegram token and GitHub token never reach the helper, and the helper never reads them. The helper opens the owner-provided persistent Chromium profile read/write for the duration of one action and closes it again; it reports `available`, `opened`, `sent`, `not-found`, `unavailable` or `failed` and never upgrades a failure.

Configuration lives in the private config file under `browser` and is validated before any action:

```json
"browser": {
  "enabled": true,
  "profilePath": "/workspace/agentmason-am020/private/browser-profile",
  "executable": "/usr/lib/chromium/chromium",
  "python": "/usr/bin/python3",
  "pythonPath": "/workspace/agentmason-am020/private/pydeps",
  "headless": false,
  "display": ":20",
  "xauthority": "/workspace/agentmason-desktop/.Xauthority",
  "monitoringEnabled": true,
  "profileEnabled": true,
  "prompt": "Pokračuj",
  "timeoutMs": 180000,
  "challengeWaitMs": 120000
}
```

All values are local and non-secret; `enabled: true` additionally requires an absolute `profilePath`. Without an explicit enabled session every browser call returns `unavailable`.

Rules the helper enforces:

- `baseUrl` accepts only the ChatGPT origin or a loopback origin, so the synthetic fixture stays on `127.0.0.1` and no arbitrary third-party origin can be targeted.
- `stableId` must match `[A-Za-z0-9_-]{1,128}`; the continuation text must be non-empty and at most 4000 characters.
- A human-verification challenge is never solved or bypassed. The helper waits at most `challengeWaitMs` for the owner to finish it in the visible window, then reports `unavailable` with `human-verification-required`.
- The `file://` navigation blocked by the administrator is not retried.
- The helper launches Chromium headed on the existing VNC desktop; a headless session is stopped by the Cloudflare challenge and is not treated as a signed-out or available session.

Unattended continuation (`browser.autoContinue: true`) accepts every agent that reports a waiting state through the receiver: the report is the eligibility, and a package that is not `ACTIVE` is recorded as context (`githubStatus`) rather than a reason to skip. The conversation is never guessed: an owner-attested identity wins, and otherwise `discover` asks the product's own history search for the package identifier and matches the result row's title leaf only, so a shared coordination conversation that quotes the identifier in its content is not a candidate. A unique match is accepted; when several conversations carry the identifier in their titles the newest is selected and the choice is reported to the owner. Titles, snippets and identifiers stay inside the helper except for the matched identifier, the candidate count and the list source. A `not-found` outcome notifies the owner and submits nothing. `/continue` as an explicit owner command still requires the whole evidence chain before the adapter is even called: an enabled browser session, owner attestations for the monitoring and profile flags (`monitoringEnabled`, `profileEnabled`), a fresh `matched` GitHub row in an `ACTIVE` or `PARTIAL` package, a `Waiting for Continue` report and an owner-attested conversation identity. The report alone never implies continuation, and eligibility is not execution: the adapter still reports `unavailable`, `not-found` or `failed` honestly.

Example config (fictional): owner.userId and owner.chatId are explicit positive Telegram identifiers. projects.Example contains repository `example/repo` and queuePath `coordination/QUEUE.json`. Store actual config and state outside the public repository. Do not put credentials in config examples or logs.

## Telegram compatibility

Telegram Bot API 10.0 (May 8, 2026) introduced bot-to-bot communication in specific contexts. Bot API 10.5 added the `can_communicate_with_bots` setting to `setMySettings`; changing it is an account setting and is not done by this service. Direct private messages require the sender to address the target bot by username and both bots to enable the feature. In groups, the bots must share the group; a bot with Bot-to-Bot Communication enabled can receive messages from other bots there. See the [API changelog](https://core.telegram.org/bots/api-changelog), [setMySettings](https://core.telegram.org/bots/api/methods/setmysettings), [sendMessage](https://core.telegram.org/bots/api/methods/sendmessage) and [Bot-to-Bot Communication](https://core.telegram.org/bots/features#bot-to-bot-communication). `getMe` does not expose this setting, so a read-only Bot API check cannot establish whether it is enabled. Do not call `setMySettings` without owner approval.

The existing MCP producer is send-only and sends to one preconfigured numeric chat ID; it has no recipient parameter and does not read updates. Therefore enabling bot-to-bot communication alone neither redirects those notifications to a bot nor gives this service an update consumer.

The optional private report adapter is disabled by default. Its `reportBot: {"userId":"34","chatId":"34"}` mapping (fictional identifiers) accepts only the configured bot in that private chat and the `AM_REPORT_V1` JSON envelope. The separate `reportGroup: {"userId":"34","chatId":"-56"}` mapping (fictional identifiers) opts into reports from one configured bot in one group/supergroup. It accepts `AM_GROUP_REPORT_V1` text and the observed four-line legacy layout: `Project | PACKAGE | ROLE`, a raw status or `Status:`/`Stav:`, a raw summary or `Summary:`/`Zhrnutie:`, then `Next:`/`Next step:`. Neither path is enabled unless its source mapping is present; group reports are never replies or owner commands. The receiver bot must already be in the group, and Telegram's bot-to-bot settings must permit the intended messages. These settings and group membership are not changed by this service. Never commit actual IDs or credentials.

Reports are validated, recorded and deduplicated as data. The poller advances the update offset only after recording the report outcome; storage failure leaves it retryable. It never replies to a bot report, invokes a command from report text, or initiates continuation. Malformed or conflicting reports are rejected. The versioned group wire format is:

```text
AM_GROUP_REPORT_V1
Project: Example
Package: EX-001
Role: A08
Status: Waiting for Continue
Summary: Synthetic status only
Next step: Review
```

The repository's continuation protocol specifies notification fields but not a versioned wire format. The existing producer emits plain text; the parser accepts the observed legacy four-line layout as well as the explicit versioned envelope, and rejects other shapes. The Pi receiver has stored matching live group reports; unmatched free-form or incomplete messages do not become reports. New producer changes or changing BotFather settings require owner approval and A06 coordination.

## Browser compatibility

ChatGPT documents [user-facing history search](https://help.openai.com/en/articles/10056348-finding-your-chats-projects-and-files-in-chatgpt), not an API for searching, reopening or submitting to an existing ChatGPT conversation. OpenAI's [Computer Use API](https://platform.openai.com/docs/guides/tools-computer-use) requires an application-supplied browser/desktop driver; [ChatGPT Work cloud browser](https://help.openai.com/en/articles/20001280-using-cloud-browser-in-chatgpt) is a user-delegated product feature. Neither documents a supported third-party API for operating a signed-in ChatGPT account's conversation history or sending a continuation into an existing chat. The [Responses conversation-state API](https://platform.openai.com/docs/guides/conversation-state) manages API-side state, not ChatGPT product history. This is the exact blocker for unattended continuation: there is still no supported programmatic interface, so this service only drives the owner-visible desktop browser on an explicit owner command, and an unavailable session leaves waiting agents waiting.

The synthetic Playwright fixture is served only over an ephemeral `127.0.0.1` HTTP server; all non-loopback page requests are blocked. It can run headless or visibly on the existing desktop using a temporary Playwright context, never the persistent Chromium profile. The earlier `file://` navigation block is not retried or bypassed.

## Rollback

No extension changes. Local preview deployment is not release acceptance. Stop any future standalone service before moving its local state file; the extension continues independently.

## Remaining work

The current producer remains the existing send-only MCP bot and fixed group; the receiver uses an explicit private `reportGroup` config. The versioned format remains a receiver contract, not a change to the sender. Independent QA and owner review of VNC exposure remain outstanding. Unattended ChatGPT continuation remains unsupported: the supervised browser session runs only on an explicit owner command, a human-verification challenge is never solved by the helper, and live results still depend on the owner-visible desktop session being signed in.

## Running local commands

Use Node.js 18 or later. Store a private JSON config and state file outside the repository:

```json
{
  "owner": {"userId": "123456789", "chatId": "123456789"},
  "reportGroup": {"userId": "234567890", "chatId": "-345678901"},
  "projects": {
    "AgentMason": {"repository": "michalholes/agentMason", "queuePath": "coordination/QUEUE.json"}
  }
}
```

All example values are fictional. Use the actual owner's authorized private chat/user IDs and the existing sender-bot/group IDs in deployment. Keep the existing receiver token in its private file; do not put it in this JSON. Keep config and state files mode `0600` in `/workspace/agentmason-am020/private`. Run one poller/state writer at a time.

- `node server/cli.mjs CONFIG STATE ingest`: consume newline-delimited structured JSON reports from an explicitly trusted local producer via stdin.
- `node server/cli.mjs CONFIG STATE status`: read project queues on main over GitHub HTTPS GET only. Optional `AM_GITHUB_READ_TOKEN` is read from the environment, not persisted.
- `node server/cli.mjs CONFIG STATE decisions`: list recorded decision requests.
- `node server/cli.mjs CONFIG STATE poll`: one incoming owner-command and optional private/group report polling cycle. Requires an explicitly configured `AM_TELEGRAM_BOT_TOKEN`; it uses `getUpdates`, which cannot run with a webhook or a competing poller. Do not poll the sender bot or start a second consumer. Polling offset and command outcomes are persisted. `/check`, `/open` and `/continue` run only when a `browser` section enables a supervised session; otherwise they return unavailable.

## Persistent Pi receiver

`agentmason-am020.service` and `poller-control.sh` run the existing receiver token inside the existing `cli-runner` container. The host systemd unit does not contain a token; the container wrapper reads the existing mode-`0600` token file. A `flock` lock prevents a second poller, and the daemon uses `getUpdates` long polling with a persistent private state file. The unit does not install or create a bot, change BotFather settings, or start a browser action.

After staging the release and private config/state, install the unit on the Pi with `sudo cp server/agentmason-am020.service /etc/systemd/system/agentmason-am020.service`, then `sudo systemctl daemon-reload` and `sudo systemctl enable --now agentmason-am020.service`. Check `systemctl status agentmason-am020.service` and `journalctl -u agentmason-am020.service`. Stop with `sudo systemctl disable --now agentmason-am020.service`. Never run the manual `poll` command concurrently with the unit. Do not acknowledge or discard an unknown backlog until its expected handling is clear.

Report ingestion through stdin is not a verified connection to outgoing MCP notifications. Do not infer authorization or continuation from notification text.

## Browser fixture and Pi desktop prerequisites

On an owner-approved test environment with Python Playwright and a supported Chromium installation, run `python server/fixture_test.py` (optionally set `AM_FIXTURE_CHROMIUM` to an installed executable). `AM_FIXTURE_HEADLESS=0 DISPLAY=:20` runs the synthetic page visibly on the VNC desktop. The test uses a temporary Playwright context, the existing sandboxed system Chromium and loopback HTTP only; it does not read or reuse the persistent profile, contact a real account, or reach external pages. Respect any administrator policy that prevents execution.

The Pi Docker runner reports Debian 12 aarch64, Node 18.20.4 and npm 9.2.0. Chromium, TigerVNC and Openbox are running in the existing container; the persistent Chromium profile is separate from the AM-020 release directories. Current compose publishes VNC port 5920 on all host IPv4 interfaces, and TigerVNC listens on non-loopback container interfaces with `VncAuth`. A local RFB greeting is reachable through the host LAN and Tailscale addresses; no VNC authentication was attempted and remote-peer reachability/firewall policy was not assessed. Do not describe this binding as loopback-only or change ports/firewall/access settings without owner approval. Login and MFA remain manual. This is not a supported unattended continuation integration.

The persistent Telegram report receiver runs under the host `agentmason-am020.service` and uses the existing `cli-runner` container/token/group. Two matching live AgentMason reports were stored in the private inventory; no Telegram reply or new test message was sent. Owner commands, live browser search and live continuation are NOT RUN. The synthetic browser fixture is intended for local loopback HTTP; the previous administrator-blocked `file://` action is not repeated.

## Unattended continuation queue

An agent enters `autoContinueQueue` when its waiting report is recorded; the queue is FIFO and persisted, and a pass handles exactly one agent in arrival order. Acceptance is the report plus an enabled session, the monitoring/profile attestations and the per-agent cooldown (`autoContinueCooldownMs`, default 30 minutes); no agent is skipped for its GitHub status. A conversation-resolution failure (no matching conversation, an ambiguous match, a discovery or storage conflict) is a failed attempt on the retry schedule, so a slow search response or a conversation that appears later does not strand the agent; monitoring-disabled and already-continued reports stay terminal skips. Every attempt and terminal skip is appended to a capped `autoContinueLog` with its outcome, attempt number and whether the owner notification was delivered, so a failure stays diagnosable after the per-agent record is overwritten. The drain continues past a finished agent. An agent that is merely not due yet is returned to its queue position without a notification.

A failed attempt is retried automatically: the second attempt runs 2 minutes after the first failure, the third 5 minutes after the second, and after three failed attempts the agent is given up with a final notification until a newer report arrives. A failure that only the owner can fix (human verification, a signed-out session, a locked profile) is never retried. The poller requeues due retries on every cycle, so a waiting agent does not need to send another report. Every attempt is persisted with its attempt number, retry schedule and the sanitized helper detail; `sent` resets nothing and a newer report starts a fresh attempt count.

## Manual conversation identity

The owner may search in the signed-in desktop manually, inspect a fictional package conversation and confirm its stable identifier. Do not select ambiguous matches. After a trusted report exists in inventory, the local operator can use `node server/cli.mjs CONFIG STATE attest Example/EX-001/A08 fixture-one` to record an explicit attestation and `node server/cli.mjs CONFIG STATE identity Example/EX-001/A08` to retrieve it. Identity assignments are stored locally, not committed. The same stable identifier cannot be assigned to different agents. Attestation is not an independently verified browser action or permission to submit a continuation. Real search compatibility remains subject to a supervised owner check.

## Independent status-report MCP

This report-only adapter is a retained development experiment, not the selected production producer. The owner clarified that a separate MCP is unnecessary; continue to use the existing Telegram notification producer. Do not register or start this adapter. A06 must reconcile whether to remove it. The following is the historical local stdio configuration used to describe its interface:

```json
{
  "mcpServers": {
    "agentmason-report": {
      "command": "node",
      "args": ["/path/to/server/mcp-report.mjs", "/private/projects.json", "/private/inventory.json"]
    }
  }
}
```

The private configuration requires only a `projects` mapping in the format above, not Telegram identifiers or tokens. The adapter implements the MCP initialization and tool lifecycle for legacy handshake clients (2024-11-05 through 2025-11-25) with newline-delimited JSON-RPC on stdio. It exposes exactly one tool, `report_status`, accepting the seven report fields. It returns recorded, duplicate, or a tool error. Retry an identical report with the same eventId; conflicting IDs are rejected. No shell, browser actions, external notification or continuation tools are exposed. A status is a reported claim, not an authoritative GitHub update.

Run one persistent MCP process per state file; do not run the CLI writer or Telegram poller concurrently against it. The local adapter does not listen on a network port. Remote gateway registration is not part of the selected integration. Do not expose an unauthenticated endpoint. A synthetic stdio client test exercises the local protocol, not the owner's remote connector. Existing Telegram notifications remain unchanged.

## Group-report compatibility

The existing Telegram notification producer is configured to send to a fixed group. Read-only Bot API checks can confirm bot identity, webhook state and group membership, but `getMe` does not reveal `can_communicate_with_bots`; do not use `setMySettings` just to probe it. Do not poll `getUpdates` for diagnosis because that can race the configured consumer or expose unrelated pending messages. No message is sent by the tests.

`group-report.mjs` parses only a configured group and bot identity, rejects forwarded messages and malformed text, and derives a stable event ID from group and message IDs. When `reportGroup` is explicitly configured, the single-cycle poller invokes it as a report-only path; it does not reply, execute instructions or initiate continuation. The old four-line fixture remains supported, but new producers should emit the versioned contract above. Example legacy fixture:

```text
Example | EX-001 | A08
Waiting for Continue
Summary: Synthetic report
Next step: Review
```

The producer has no formal versioned envelope; the legacy four-line layout is accepted when it contains a supported status, summary and next-step field. On this Pi, two matching live AgentMason reports were parsed and persisted; other updates that did not satisfy the contract were not recorded as reports. The polling cursor was advanced after the backlog was handled, and the remaining pending count returned to zero. The optional stdio report MCP remains unregistered; the owner clarified that an additional outbound adapter is unnecessary. A06 retains integration and acceptance ownership.
