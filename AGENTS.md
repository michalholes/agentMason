# AgentMason — agent operating rules

GitHub is the authoritative project record. A06 owns coordination, the central queue, integration and releases; A02 independently verifies exact candidates. The persistent coordination issue is #19.

## Activation and ownership
- Read this file and `coordination/QUEUE.json` from main. A06 also reads `coordination/A06.md`, ROADMAP.md and DECISIONS.md.
- Only entries in QUEUE.json `packages` are executable work packages. Entries in `requirements` preserve original issue scopes and are delivered under their `parent` package; never claim or activate them separately. A06 records acceptance per linked requirement before closing its issue.
- Start only an explicitly assigned READY package. Verify dependencies, base SHA, issue state and existing claims. Post one issue claim with package ID, role and exact base SHA. Only one active work chat per package; preserve ownership and head on replacement.
- Work on the assigned feature branch within the documented ownership. If dependencies are unsatisfied or the scope conflicts, report the blocker; do not silently change the queue.
- A06 alone edits the queue/checkpoint and integrates. A06 may implement non-conflicting work but cannot independently accept its own implementation.
- Status vocabulary: WAITING, READY, ACTIVE, PARTIAL, BLOCKED, REVIEW, VERIFIED, INTEGRATED, DONE, CANCELLED. READY is authorization to start, not acceptance. Issue claims and evidence are recorded before A06 reconciles status.
- Handoff: PR and issue comment with exact head, changed files, actual tests, unverified criteria, blockers and remaining work. QA uses PASS, FAIL, BLOCKED, NOT RUN and differentiates local/synthetic/live results.
- A06 refreshes the concise checkpoint after significant steps; waiting packages receive a fresh exact base and ownership before activation.

- When assigning actionable follow-up work to an already claimed package, A06 reconciles its queue status to ACTIVE in the same coordination cycle. PARTIAL records incomplete work without a current actionable assignment; it must not be left as the status of an actively assigned review. Reconcile status on handoff and preserve outstanding acceptance evidence.

## Product boundaries
Preserve Manifest V3, existing profiles and local data, English/Slovak, light/dark/system themes, official transparent logo and in-place update compatibility. GitHub access in the extension stays read-only. Repository agents may perform authorized repository maintenance. No new permissions, telemetry, mandatory paid services, limits or continuation changes without owner approval. Respect platform rules; see AGENT_PROTOCOL.md and README.md. No hosted CI or GitHub Actions workflows; run local tests. Use fictional examples and synthetic data; never publish credentials or private project/user data. All repository documentation, issues, comments, commits, PRs and releases are in English. Version consistency and release provenance are mandatory; never represent unverified results as accepted. A06 increments the development build version for each new integrated product-code candidate intended for owner testing, synchronizing manifest.json, package.json, dashboard display, README and CHANGELOG. Coordination-only edits do not require a version increment. A development version increment is not a release or acceptance; preserve release gates and exact-commit build provenance.

## Development test builds — standing owner authorization
After reviewed integration and version synchronization, A06 immediately publishes the exact development candidate in approved-test-build.json with candidate-specific provenance referencing the standing owner authorization (D-020 amendment). Do not request or wait for separate approval of each version. Before publishing, verify that the exact candidate source tree and archive satisfy the existing installed native updater's runtime-layout and blob-verification rules. Preserve compatible repository layout; do not weaken validation. Combined regression may proceed independently; it is not a prerequisite to development test catalog availability. Record unverified criteria honestly. Installation remains explicitly user-initiated. Stable releases, D-013, and independent acceptance requirements are unchanged.

## Coordination
Only A06 updates the authoritative queue and integrates reviewed candidates. Coordinate non-overlapping ownership and prioritize coherent work packages. Do not invent progress or infer live acceptance from synthetic tests. Keep existing roadmap and issues; do not duplicate them. Read only the relevant history. Follow AGENT_PROTOCOL.md for continuation signals.

## Local execution cost
ChatGPT agents handle all repository reads, implementation, documentation, PR management, reviews and tests they can actually perform. Delegate to the owner-side local agent only the specific remaining work that cannot objectively be performed in the available ChatGPT environment. Document the concrete blocker, exact candidate, minimum local commands or observations and expected evidence. Do not delegate a whole package merely because one test needs a local environment; resume remaining repository work in ChatGPT after local evidence. This does not authorize bypassing restrictions or retrying refused operations.
