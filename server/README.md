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

Telegram Bot API 10.0 (May 8, 2026) introduced supported bot-to-bot communication in specific contexts. See the [API changelog](https://core.telegram.org/bots/api-changelog) and [Bot-to-Bot Communication](https://core.telegram.org/bots/features#bot-to-bot-communication). Both bots must enable the feature for direct private bot-to-bot messages. The existing MCP still sends only to its preconfigured owner chat; it cannot select a recipient. Enabling this feature does not automatically deliver the existing owner notifications to a different bot.

The optional incoming private report adapter is disabled by default. To test it with authorized bots, configure `reportBot: {"userId":"34","chatId":"34"}` alongside the existing owner and projects configuration (fictional identifiers only). A separately authorized producer must send a plain-text message with the exact prefix `AM_REPORT_V1` followed by a newline and a JSON object with the existing report fields. The receiving bot ID and credentials are configured separately by the owner; never commit them. The source must be the configured private bot identity, not a forwarded or group message. Existing owner messages and explicit owner commands remain separate.

Reports are validated, recorded and deduplicated as data. The adapter never replies to a bot report, invokes a command, or initiates continuation. Malformed or conflicting reports are rejected; an inventory storage failure does not acknowledge the update. Polling records the last recognized report outcome and offset. Live delivery has not been tested. Any producer changes or additional Telegram destinations require owner approval and A06 coordination.

## Browser compatibility

ChatGPT documents built-in search for chats and projects (https://help.openai.com/en/articles/10056348-finding-your-chats-projects-and-files-in-chatgpt). This confirms a user-facing search feature, not a supported unattended continuation API. The local synthetic fixture and Playwright test cover unique selection, stable identity, ambiguous and missing matches. The browser test was attempted in a separate sandbox but navigation to the local fixture was blocked by administrator policy. Browser acceptance remains BLOCKED in that environment; no policy bypass is attempted. Live Pi session checks remain outstanding. Without supported execution, leave waiting agents waiting. Never report candidate status as execution.

## Rollback

No extension changes. Local preview deployment is not release acceptance. Stop any future standalone service before moving its local state file; the extension continues independently.

## Remaining work

Trusted producer integration decision, independent QA, supported live browser integration and owner-managed desktop prerequisites. Real Telegram ingestion and live browser operation are NOT RUN.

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
- `node server/cli.mjs CONFIG STATE poll`: one incoming owner-command and optional bot-report polling cycle. Requires an explicitly configured `AM_TELEGRAM_BOT_TOKEN` for an authorized command bot that supports getUpdates and has no competing consumer. Do not reuse the existing outgoing MCP bot without confirming its ownership and configuration. Polling offset and command outcomes are persisted. An interrupted command is not automatically replayed. Browser commands currently return unavailable.

No long-running service installation or existing Telegram bot reconfiguration is included. Report ingestion through stdin is not a verified connection to outgoing MCP notifications. Do not infer authorization or continuation from notification text.

## Browser fixture and Pi desktop prerequisites

On an owner-approved test environment with Python Playwright and a supported Chromium installation, run `python server/fixture_test.py` (optionally set `AM_FIXTURE_CHROMIUM` to an installed executable). The fixture uses no real account or external web service. Respect any administrator policy that prevents execution.

The Pi Docker runner reports Debian 12 aarch64, Node 18.20.4 and npm 9.2.0. The owner subsequently installed and started Chromium, TigerVNC and Openbox in the private desktop container and reported successful manual login. The runtime process check passed. The owner selected a private container-local virtual desktop; coordinate installation and lifecycle with A06, preferably in a separately managed desktop container to avoid changing other agents' runtime. Required components are a compatible Chromium, TigerVNC, Openbox and a persistent private browser profile. Use authenticated private access only; no public VNC port or account credentials in repository files. Verify port bindings and persistence on the owner-managed host before deployment. Login and MFA are performed manually by the owner. This is not a supported unattended continuation integration.

A local preview was deployed on Pi, not a production release. Real Telegram command delivery, MCP report ingestion, live browser search and live continuation are NOT RUN; synthetic browser fixture is BLOCKED in the tested sandbox.

## Manual conversation identity

The owner may search in the signed-in desktop manually, inspect a fictional package conversation and confirm its stable identifier. Do not select ambiguous matches. After a trusted report exists in inventory, the local operator can use `node server/cli.mjs CONFIG STATE attest Example/EX-001/A08 fixture-one` to record an explicit attestation and `node server/cli.mjs CONFIG STATE identity Example/EX-001/A08` to retrieve it. Identity assignments are stored locally, not committed. The same stable identifier cannot be assigned to different agents. Attestation is not an independently verified browser action or permission to submit a continuation. Real search compatibility remains subject to a supervised owner check.

## Independent status-report MCP

The owner selected a separate report-only adapter instead of changing the existing Telegram MCP. Start it with an authorized local MCP host using stdio:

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

Run one persistent MCP process per state file; do not run the CLI writer or Telegram poller concurrently against it. The local adapter does not listen on a network port. Remote gateway registration must be performed through the owner's existing authorized MCP infrastructure, with one writer and private access. Do not expose an unauthenticated endpoint. A synthetic stdio client test exercises the local protocol, not the owner's remote connector. Existing Telegram notifications remain unchanged.

## Offline group-report format experiment

The existing Telegram notification producer was configured by the owner to send to a fixed group. Sending to that group was verified separately; receipt by the second bot is not verified. The standalone private-bot intake above does not accept group messages.

`group-report.mjs` provides an offline parser for synthetic fixtures only. It requires a matching configured group and bot identity, rejects forwarded messages and malformed text, and derives a stable event identifier from group and message IDs. It does not poll Telegram, read a live account, execute instructions or connect to a browser. Example proposed fixture (not an established producer format):

```text
Example | EX-001 | A08
Waiting for Continue
Summary: Synthetic report
Next step: Review
```

Actual notification formatting is not yet verified. Do not treat successful fixture parsing as production compatibility. The optional stdio report MCP remains unregistered; the owner clarified that an additional outbound adapter is unnecessary. A06 must reconcile its disposition and the outstanding integration requirements. No blocked operation is repeated.
