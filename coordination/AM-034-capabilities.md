# AM-034 — capability investigation (2026-12-16)

Scope: owner-approved cost-conscious workflow; no new permissions, services, platform requests, telemetry, worker/probe changes or continuation policy changes.

| Capability | Verified support / evidence | Implementation boundary |
|---|---|---|
| Model and reasoning preferences | Local Chrome storage is already used by the dashboard; OpenAI documents user selection in the message-box model picker and account/model-dependent level availability. | Editable, local per-role recommendations. No claim that a model is available or selected. No automatic clicking, prompt injection, dispatch or fallback. |
| Account allowance, reset time, and credit balance | OpenAI documents Settings → Usage and notices for exhausted limits. | Dashboard explicitly marks these measurements unavailable; owner checks the native settings. No documented, authorized extension API for signed-in ChatGPT account usage was identified. API usage/billing for developer projects is not a substitute. |
| Actual model and usage per task | OpenAI documents some per-model or per-chat usage analytics in the Codex desktop app, depending on account and availability. | No web extension measurement or automatic model-change verification was established; no scraping or undocumented endpoint. Actual model, tokens and credit cost marked unavailable. |
| Pause / resume | Existing dashboard controls change AgentMason monitoring mode through the existing worker action route, not ChatGPT task state. OpenAI describes user action at approval or sign-in pauses. | Keep current controls and protocol unmodified. No automatic usage-triggered pause/resume, quota circumvention or interception of generation. |
| Efficiency reporting | Existing developer-mode history intelligence derives confirmed sends, observed busy intervals and inferred cycle intervals from local observations. | Continue to use those existing statistics; explicitly distinguish them from tokens, cost, actual reasoning/model or independently accepted output. No invented cost or conversion from cycles to credits. |

Sources (official documentation consulted 2026-12-16):
- [Choosing a model in ChatGPT](https://help.openai.com/en/articles/20001354-choosing-a-model-in-chatgpt) — user selection, model-specific levels, plan/project availability.
- [Understanding ChatGPT and Codex shared usage limits](https://help.openai.com/en/articles/20001625-understanding-chatgpt-and-codex-shared-usage-limits) — Usage settings, allowance and reset time; usage is task- and model-dependent.
- [Managing usage with GPT-6 Astra in ChatGPT and Codex](https://help.openai.com/en/articles/20001516-managing-usage-with-gpt-6-astra-in-chatgpt-and-codex) — account-level balance and desktop analytics.
- Repository inspection: manifest.json, dashboard.js, worker.js, history-intelligence.js and intelligence-ui.js at assigned base.

No live signed-in account inspection or live automated action was run. Preferences do not assert availability, are not quotas, and do not alter any monitored conversation. Exact cost per accepted result requires independent acceptance evidence and an authorized measurement source; currently unavailable.
