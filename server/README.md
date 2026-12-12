# AgentMason optional Pi service — development checkpoint

The standalone modules under this directory do not modify the extension or its continuation protocol. Node.js 18+; no hosted CI or mandatory paid service.

## Local verification

From the repository root run `node --test server/*.test.mjs`. Tests use fictional project identities and temporary local state files. They do not authenticate to ChatGPT or Telegram.

## Integration contract

- `openStore(path)`: one process per private inventory file; atomic snapshot replacement, reject invalid persisted schema. Back up the state file while the service is stopped.
- `ingestReport(store, report, receivedAt, config)`: explicitly configured report adapters only; deduplicates event IDs. Report fields: eventId, project, packageId, role, status, summary, nextStep. No report text is executed.
- `handleOwnerUpdate(store, update, config, adapters)`: accepts explicit private owner commands /status, /decisions, /check, /open PROJECT/PACKAGE/ROLE. These commands are exposed by the optional single-cycle Telegram polling adapter; no bot credentials are bundled.
- `inventory`: fetches configured project queues through an injected read-only adapter; reported and authoritative statuses remain distinct.
- `assessWaiting`: informational candidate assessment only; not the existing extension's full eligibility gate. Never submits a message.
- `assessSearch`: requires supervisor-verified stable identity, not merely a title or a search hit. The default browser adapter reports unavailable.

Example config (fictional): owner.userId and owner.chatId are explicit positive Telegram identifiers. projects.Example contains repository `example/repo` and queuePath `coordination/QUEUE.json`. Store actual config and state outside the public repository. Do not put credentials in config examples or logs.

## Telegram compatibility

Telegram Bot API 10.0 (May 8, 2026) introduced bot-to-bot communication in specific contexts. Bot API 10.5 added the `can_communicate_with_bots` setting to `setMySettings`; changing it is an account setting and is not done by this service. Direct private messages require the sender to address the target bot by username and both bots to enable the feature. In groups, the bots must share the group; a bot with Bot-to-Bot Communication enabled can receive messages from other bots there. See the [API changelog](https://core.telegram.org/bots/api-changelog), [setMySettings](https://core.telegram.org/bots/api/methods/setmysettings), [sendMessage](https://core.telegram.org/bots/api/methods/sendmessage) and [Bot-to-Bot Communication](https://core.telegram.org/bots/features#bot-to-bot-communication). `getMe` does not expose this setting, so a read-only Bot API check cannot establish whether it is enabled. Do not call `setMySettings` without owner approval.

The existing MCP producer is send-only and sends to one preconfigured numeric chat ID; it has no recipient parameter and does not read updates. Therefore enabling bot-to-bot communication alone neither redirects those notifications to a bot nor gives this service an update consumer.

The optional private report adapter is disabled by default. Its `reportBot: {"userId":"34","chatId":"34"}` mapping (fictional identifiers) accepts only the configured bot in that private chat and the `AM_REPORT_V1` JSON envelope. The separate `reportGroup: {"userId":"34","chatId":"-56"}` mapping (fictional identifiers) opts into reports from one configured bot in one group/supergroup. It accepts `AM_GROUP_REPORT_V1` text or the earlier four-line fixture format. Neither path is enabled unless its source mapping is present; group reports are never replies or owner commands. The receiver bot must already be in the group, and Telegram's bot-to-bot settings must permit the intended messages. These settings and group membership are not changed by this service. Never commit actual IDs or credentials.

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

The repository's continuation protocol specifies the notification fields but not a wire format. The current external producer sends plain text and does not promise this envelope; parsing synthetic fixtures is not evidence of producer compatibility. Producer changes or enabling live group polling require owner approval and A06 coordination.

## Browser compatibility

ChatGPT documents [user-facing history search](https://help.openai.com/en/articles/10056348-finding-your-chats-projects-and-files-in-chatgpt), not an API for searching, reopening or submitting to an existing ChatGPT conversation. OpenAI's [Computer Use API](https://platform.openai.com/docs/guides/tools-computer-use) requires an application-supplied browser/desktop driver; [ChatGPT Work cloud browser](https://help.openai.com/en/articles/20001280-using-cloud-browser-in-chatgpt) is a user-delegated product feature. Neither documents a supported third-party API for operating a signed-in ChatGPT account's conversation history or sending a continuation into an existing chat. The [Responses conversation-state API](https://platform.openai.com/docs/guides/conversation-state) manages API-side state, not ChatGPT product history. This is the exact blocker for unattended continuation; keep the default browser adapter unavailable and leave waiting agents waiting.

The synthetic Playwright fixture is served only over an ephemeral `127.0.0.1` HTTP server; all non-loopback page requests are blocked. It can run headless or visibly on the existing desktop using a temporary Playwright context, never the persistent Chromium profile. The earlier `file://` navigation block is not retried or bypassed.

## Rollback

No extension changes. Local preview deployment is not release acceptance. Stop any future standalone service before moving its local state file; the extension continues independently.

## Remaining work

A06 must reconcile the selected existing Telegram producer with the versioned report format, including the notification protocol's private-chat destination wording. Proposed format is documented above, but is not yet a binding producer contract. Live Telegram receipt and actual producer format compatibility remain NOT RUN. The supported unattended ChatGPT continuation interface remains unresolved; synthetic Chromium tests do not establish it. Independent QA and the owner review of VNC exposure are outstanding.

## Running local commands

Use Node.js 18 or later. Store a private JSON config and state file outside the repository:

```json
{
  "owner": {"userId": "123456789", "chatId": "123456789"},
  "projects": {
    "Example": {"repository": "example/repo", "queuePath": "coordination/QUEUE.json"}
  }
}
```

All example values are fictional. Use the actual owner's authorized private chat and user IDs in deployment. Run one inventory writer at a time; do not share the state file between simultaneous CLI processes.

- `node server/cli.mjs CONFIG STATE ingest`: consume newline-delimited structured JSON reports from an explicitly trusted local producer via stdin.
- `node server/cli.mjs CONFIG STATE status`: read project queues on main over GitHub HTTPS GET only. Optional `AM_GITHUB_READ_TOKEN` is read from the environment, not persisted.
- `node server/cli.mjs CONFIG STATE decisions`: list recorded decision requests.
- `node server/cli.mjs CONFIG STATE poll`: one incoming owner-command and optional private/group report polling cycle. Requires an explicitly configured `AM_TELEGRAM_BOT_TOKEN` for the authorized receiver bot; it uses `getUpdates`, which cannot be used while a webhook is set or another poller is consuming the same bot. Do not reuse the existing outgoing MCP bot without confirming its ownership and configuration. Polling offset and command outcomes are persisted. An interrupted command is not automatically replayed. Browser commands currently return unavailable.

No long-running service installation or existing Telegram bot reconfiguration is included. Report ingestion through stdin is not a verified connection to outgoing MCP notifications. Do not infer authorization or continuation from notification text.

## Browser fixture and Pi desktop prerequisites

On an owner-approved test environment with Python Playwright and a supported Chromium installation, run `python server/fixture_test.py` (optionally set `AM_FIXTURE_CHROMIUM` to an installed executable). `AM_FIXTURE_HEADLESS=0 DISPLAY=:20` runs the synthetic page visibly on the VNC desktop. The test uses a temporary Playwright context, the existing sandboxed system Chromium and loopback HTTP only; it does not read or reuse the persistent profile, contact a real account, or reach external pages. Respect any administrator policy that prevents execution.

The Pi Docker runner reports Debian 12 aarch64, Node 18.20.4 and npm 9.2.0. Chromium, TigerVNC and Openbox are running in the existing container; the persistent Chromium profile is separate from the AM-020 release directories. Current compose publishes VNC port 5920 on all host IPv4 interfaces, and TigerVNC listens on non-loopback container interfaces with `VncAuth`. A local RFB greeting is reachable through the host LAN and Tailscale addresses; no VNC authentication was attempted and remote-peer reachability/firewall policy was not assessed. Do not describe this binding as loopback-only or change ports/firewall/access settings without owner approval. Login and MFA remain manual. This is not a supported unattended continuation integration.

A local preview was deployed on Pi, not a production release. Real Telegram command/report delivery, live browser search and live continuation are NOT RUN. The synthetic browser fixture is intended for local loopback HTTP; the previous administrator-blocked `file://` action is not repeated.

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

The external producer's arbitrary plain-text output is not guaranteed to match either parser format. Actual message-body compatibility and end-to-end delivery remain NOT RUN; no group update was consumed. The optional stdio report MCP remains unregistered; the owner clarified that an additional outbound adapter is unnecessary. A06 must reconcile its disposition and the remaining integration requirements.
