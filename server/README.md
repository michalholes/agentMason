# AgentMason optional Pi service — development checkpoint

The standalone modules under this directory do not modify the extension or its continuation protocol. Node.js 18+; no hosted CI or mandatory paid service.

## Local verification

From the repository root run `node --test server/*.test.mjs`. Tests use fictional project identities and temporary local state files. They do not authenticate to ChatGPT or Telegram.

## Integration contract

- `openStore(path)`: one process per private inventory file; atomic snapshot replacement, reject invalid persisted schema. Back up the state file while the service is stopped.
- `ingestReport(store, report, receivedAt, config)`: trusted local producer only; deduplicates event IDs. Report fields: eventId, project, packageId, role, status, summary, nextStep. No report text is executed.
- `handleOwnerUpdate(store, update, config, adapters)`: accepts explicit private owner commands /status, /decisions, /check, /open PROJECT/PACKAGE/ROLE. These are command-model interfaces, not an installed Telegram transport.
- `inventory`: fetches configured project queues through an injected read-only adapter; reported and authoritative statuses remain distinct.
- `assessWaiting`: informational candidate assessment only; not the existing extension's full eligibility gate. Never submits a message.
- `assessSearch`: requires supervisor-verified stable identity, not merely a title or a search hit. The default browser adapter reports unavailable.

Example config (fictional): owner.userId and owner.chatId are explicit positive Telegram identifiers. projects.Example contains repository `example/repo` and queuePath `coordination/QUEUE.json`. Store actual config and state outside the public repository. Do not put credentials in config examples or logs.

## Telegram compatibility

The existing MCP sends an outgoing notification to the owner's private chat. Telegram documents that bots do not see messages from other bots (https://core.telegram.org/bots/faq). A second Bot API consumer cannot be assumed to receive those notifications; a supported report-producer integration must be established separately. Keep the existing owner notification unchanged. No user-session workaround, bot-to-bot relay or interpretation of report text as authorization is implemented. An explicit owner command arriving through a supported incoming transport is a separate event.

## Browser compatibility

ChatGPT documents built-in search for chats and projects (https://help.openai.com/en/articles/10056348-finding-your-chats-projects-and-files-in-chatgpt). This confirms a user-facing search feature, not a supported unattended continuation API. Supervised synthetic identity checks are provided at model level; actual browser/Playwright fixture and live Pi session checks remain outstanding. Without supported execution, leave waiting agents waiting. Never report candidate status as execution.

## Rollback

No extension changes or deployment in this checkpoint. Stop any future standalone service before moving its local state file; the extension continues independently.

## Remaining work

Runnable local entry point and read-only queue adapter, supported owner-command transport, trusted producer integration decision, supervised browser fixture, operational documentation and independent QA. Real Telegram ingestion and live browser operation are NOT RUN.
