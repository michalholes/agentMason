# AgentMason optional Pi service — development checkpoint

The standalone modules under this directory do not modify the extension or its continuation protocol. Node.js 18+; no hosted CI or mandatory paid service.

## Local verification

From the repository root run `node --test server/*.test.mjs`. Tests use fictional project identities and temporary local state files. They do not authenticate to ChatGPT or Telegram.

## Integration contract

- `openStore(path)`: one process per private inventory file; atomic snapshot replacement, reject invalid persisted schema. Back up the state file while the service is stopped.
- `ingestReport(store, report, receivedAt, config)`: trusted local producer only; deduplicates event IDs. Report fields: eventId, project, packageId, role, status, summary, nextStep. No report text is executed.
- `handleOwnerUpdate(store, update, config, adapters)`: accepts explicit private owner commands /status, /decisions, /check, /open PROJECT/PACKAGE/ROLE. These commands are exposed by the optional single-cycle Telegram polling adapter; no bot credentials are bundled.
- `inventory`: fetches configured project queues through an injected read-only adapter; reported and authoritative statuses remain distinct.
- `assessWaiting`: informational candidate assessment only; not the existing extension's full eligibility gate. Never submits a message.
- `assessSearch`: requires supervisor-verified stable identity, not merely a title or a search hit. The default browser adapter reports unavailable.

Example config (fictional): owner.userId and owner.chatId are explicit positive Telegram identifiers. projects.Example contains repository `example/repo` and queuePath `coordination/QUEUE.json`. Store actual config and state outside the public repository. Do not put credentials in config examples or logs.

## Telegram compatibility

The existing MCP sends an outgoing notification to the owner's private chat. Telegram documents that bots do not see messages from other bots (https://core.telegram.org/bots/faq). A second Bot API consumer cannot be assumed to receive those notifications; a supported report-producer integration must be established separately. Keep the existing owner notification unchanged. No user-session workaround, bot-to-bot relay or interpretation of report text as authorization is implemented. An explicit owner command arriving through a supported incoming transport is a separate event.

## Browser compatibility

ChatGPT documents built-in search for chats and projects (https://help.openai.com/en/articles/10056348-finding-your-chats-projects-and-files-in-chatgpt). This confirms a user-facing search feature, not a supported unattended continuation API. The local synthetic fixture and Playwright test cover unique selection, stable identity, ambiguous and missing matches. The browser test was attempted in a separate sandbox but navigation to the local fixture was blocked by administrator policy. Browser acceptance remains BLOCKED in that environment; no policy bypass is attempted. Live Pi session checks remain outstanding. Without supported execution, leave waiting agents waiting. Never report candidate status as execution.

## Rollback

No extension changes or deployment in this checkpoint. Stop any future standalone service before moving its local state file; the extension continues independently.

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
- `node server/cli.mjs CONFIG STATE poll`: one incoming owner-command polling cycle. Requires an explicitly configured `AM_TELEGRAM_BOT_TOKEN` for an authorized command bot that supports getUpdates and has no competing consumer. Do not reuse the existing outgoing MCP bot without confirming its ownership and configuration. Polling offset and command outcomes are persisted. An interrupted command is not automatically replayed. Browser commands currently return unavailable.

No long-running service installation or existing Telegram bot reconfiguration is included. Report ingestion through stdin is not a verified connection to outgoing MCP notifications. Do not infer authorization or continuation from notification text.

## Browser fixture and Pi desktop prerequisites

On an owner-approved test environment with Python Playwright and a supported Chromium installation, run `python server/fixture_test.py` (optionally set `AM_FIXTURE_CHROMIUM` to an installed executable). The fixture uses no real account or external web service. Respect any administrator policy that prevents execution.

The Pi Docker runner reports Debian 12 aarch64, Node 18.20.4 and npm 9.2.0. Chromium, Xvnc, Openbox and Node Playwright were not found on the inspected PATH/workspace. No desktop display variable was reported. The owner selected a private container-local virtual desktop; coordinate installation and lifecycle with A06, preferably in a separately managed desktop container to avoid changing other agents' runtime. Required components are a compatible Chromium, TigerVNC, Openbox and a persistent private browser profile. Use authenticated private access only; no public VNC port or account credentials in repository files. Verify port bindings and persistence on the owner-managed host before deployment. Login and MFA are performed manually by the owner. This is not a supported unattended continuation integration.

No desktop installation or deployment is claimed. Real Telegram command delivery, MCP report ingestion, live browser search and live continuation are NOT RUN; synthetic browser fixture is BLOCKED in the tested sandbox.

## Manual conversation identity

The owner may search in the signed-in desktop manually, inspect a fictional package conversation and confirm its stable identifier. Do not select ambiguous matches. After a trusted report exists in inventory, the local operator can use `node server/cli.mjs CONFIG STATE attest Example/EX-001/A08 fixture-one` to record an explicit attestation and `node server/cli.mjs CONFIG STATE identity Example/EX-001/A08` to retrieve it. Identity assignments are stored locally, not committed. The same stable identifier cannot be assigned to different agents. Attestation is not an independently verified browser action or permission to submit a continuation. Real search compatibility remains subject to a supervised owner check.
