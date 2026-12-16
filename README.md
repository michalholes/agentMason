# AgentMason

<p align="center">
  <img src="assets/logo-transparent.webp" alt="AgentMason official logo" width="240">
</p>

AgentMason is a local Chrome extension (Manifest V3, Chrome 120+) for monitoring work-package and ordinary conversations, with optional signal-gated continuation and read-only GitHub status checks.

It provides a dashboard for multiple conversations, project-specific configuration, cycle counters, event history, English and Slovak interfaces, and light, dark and system themes.

## License

AgentMason software is licensed under the GNU General Public License, version 3 only (`GPL-3.0-only`). See [LICENSE](LICENSE) for the full terms and [BRANDING.md](BRANDING.md) for official branding and non-endorsement guidance. Any separately identified third-party material retains its applicable terms.

## Installation

1. Download the source code and extract it to a dedicated directory.
2. Open `chrome://extensions` and enable Developer mode.
3. Select **Load unpacked** and choose the directory containing `manifest.json`.
4. Pin AgentMason and open its dashboard using the extension icon.
5. Create a project or general conversation profile and add the conversations you want to monitor.

### Updating an existing installation

Replace the files in the original extension directory and reload the extension at `chrome://extensions`. Do not uninstall it. This preserves its identity, stored agents, profiles, token, history and counters.

A fresh public installation has no predefined profiles. Create your own via **Conversation profiles → New project profile** or **New general profile**. Examples and tests use fictional projects and repositories.

## Reliability and controls

The dashboard opens directly to the conversation list with its add, profile, check, automation, bulk, archive and filter controls. The normal view ends after the conversation table. Enable **Developer mode** beside Settings to reveal the technical footer, four summary metrics, discovery and profile suggestions, portable inventory and imported statistics, project overview, local cycle statistics and event history. The local display preference defaults to off and survives dashboard reloads and browser restarts; it is not included in portable configuration. A compact indicator on the switch points to pending discovery, new profile suggestions or GitHub health details without automatically expanding them. The metrics continue to count non-archived conversations independently of the current filter or archive view. Open **Settings** (gear in the header) for diagnostic thresholds, sound preferences, configuration import/export, Google Drive, updates and GitHub credentials. **Back to conversations** returns to the list without changing the current filters or monitoring state. Language and theme remain in the header.

The global automation switch is local to this installation and defaults to enabled for existing installations. Turning it off disables automatic registration, start, reopening, and prompt submission, without changing profile preferences or stopping manual monitoring. Explicit manual start, stop, pause, resume, and checks remain available. This switch is retained across browser restarts and configuration imports; it is not exported or synchronized. The optional Drive backup/sync controls remain separate.

The dashboard shows unavailable, discarded and loading tabs, the last successful tab observation, and informational inactivity and long-generation alerts. The two thresholds are configurable in minutes (defaults: 15 and 30; zero disables that alert). Inactivity is an estimate based on repeated idle observations and the count of visible turns, not message content. Long generation is measured from the first observed busy state, not from an inferred generation start. Missing or failed observations interrupt timing. Neither alert initiates continuation or alters eligibility. Diagnostic preferences and timestamps stay local.

### Model preferences and usage visibility

In Settings, save a preferred model and reasoning level for each role (A01–A06, or a custom role). The model/reasoning suggestions are editable text, not a catalog of guaranteed available combinations. A blank choice means not set; Clear removes that role's saved values. Preferences are stored in a separate device-local Chrome storage key and survive reloads/normal in-place updates. They are intentionally not part of project profiles, portable backup, cloud synchronization or continuation dispatch. Existing monitoring and saved data are unchanged.

The dashboard is advisory only. Select the actual model and reasoning manually in the ChatGPT conversation; the extension cannot verify the selected model or current account limits. See the [capability investigation](coordination/AM-034-capabilities.md) for what is supported and what remains unavailable.

The dashboard search matches conversation title, package ID, role, project and state, ignoring case and accents. Project and status filters combine with the search. Activity, cycle count and name sorting operate within project groups. Choices and collapsed groups survive periodic data refreshes while the dashboard remains open.

The extension icon badge counts distinct conversations needing attention, including blocked packages, unexpected monitoring pauses, missing or discarded tabs and GitHub errors. Ordinary waiting, review, manual pause, loading and completed work are not counted. The badge clears when no actionable problem remains. Optional system notification sounds are disabled by default and can be enabled separately for GitHub, tab and monitoring problems. A sound is requested only when a new enabled category appears; actual audible playback depends on Chrome and operating-system notification settings. The existing notifications permission is sufficient.

Use **Archive** on a stopped conversation to retain its identity, settings, cycles and history while removing it from the active list. **Show archive** displays these records; **Restore from archive** returns the record in a manually stopped state. Manually archived records cannot be started by bulk actions or automatically restored and still prevent duplicate registration. A successful Chrome tab inventory automatically archives tracked conversations whose matching tab is absent, and restores the same record when the conversation returns, even with a different tab ID. The archive displays its automatic availability reason. Loading/discarded tabs, unresolved navigation and failed observations are not proof of absence. Automatic availability archives retain the previous local monitoring intent, counters, configuration and unresolved execution evidence; monitoring is suspended while archived. Reappearance is not a Start command: manual stops and pauses stay intact, and the existing global control and eligibility checks still apply. Explicit Stop/Pause can also cancel the corresponding monitoring intent while an availability record is archived. Tab events only reconcile the local inventory; they do not initiate monitoring checks or browser actions. Archiving and restoring do not change GitHub status. Archive origin and prior lifecycle are persisted in local installation state, not exported as executable state in configuration or Drive backups; existing portable inventory, history and statistics formats are unchanged. Legacy archives without an origin remain manual archives. Sound preferences are also local installation state.

## General conversation profiles

The default additional readiness delay is **0 seconds** for new conversations and both profile types. The existing monitoring/check interval (minimum 30 seconds), signal recognition, GitHub eligibility and all other continuation checks remain unchanged. Custom nonzero delays remain available. On the first local load after upgrading, all saved conversation records (including archived records) and profiles with the former stored delay of exactly 10 seconds are changed to 0; the old default and an intentionally selected 10 cannot be distinguished. Other stored delay values are preserved. The upgrade is persisted once, so later edits or explicit configuration/backup restores of a 10-second delay are respected. Portable backup data and encrypted synchronization bases are not rewritten; the live configuration is projected through the existing export/sync logic.

Use **Conversation profiles → New general profile** to save reusable local manual-review settings: a name, prompt, check interval, delay and cycle limit. No repository, GitHub token, package ID, regular expression, project binding or queue document is required. Existing repository-backed profiles are not converted.

Open **Add by profile**, select a saved general profile, scan open conversations, and explicitly select the tabs to add. The local scan starts with nothing selected. Already tracked conversations and duplicate or unavailable tabs are identified; the worker rechecks the selected tab identity and saved settings before adding. Adding a general conversation makes no GitHub request or permission request. The selected records start stopped; use **Start**, **Pause**, **Resume** or **Stop** to control each one. The profile does not register unselected conversations or initiate background prompt submission.

Local manual monitoring shows the generation/ready state and notifies when manual review is required. Use **Prepare prompt** to review and copy the configured prompt, then submit it yourself and confirm or cancel the preparation using the existing controls. The general profile is distinct from repository-backed profiles in the selector; local manual records are labeled separately in the dashboard. Profile settings can be reused or exported/imported with project profiles. Changes to a saved profile apply to future additions, not existing monitored records.

## Project profiles and GitHub

Profiles can be created or edited in the graphical dashboard form or advanced JSON. Each repository-backed profile specifies an optional project identifier, a regular expression for work-package identifiers, and the relevant GitHub configuration.

GitHub access is optional and read-only. The extension uses GET requests to the official issue and repository-contents endpoints, and, only during explicitly requested profile discovery, repository metadata/list/search, branch and tree endpoints. For private repositories, use a fine-grained personal access token limited to the required repositories with Contents: Read-only and Issues: Read-only permissions. The token is stored locally, unencrypted, and is not included in logs or web page content. Public repositories may work without a token.

The following fictional queue illustrates the supported structure:

```json
{
  "packages": [
    {"id": "EX-001", "status": "DONE", "dependencies": []},
    {"id": "EX-002", "status": "WAITING", "dependencies": ["EX-001"]}
  ]
}
```

**Assisted setup (0.4.0 development candidate).** Open a local prefix suggestion with **Set up profile**, or choose **New project profile**. An unambiguous unknown prefix and project ID are prefilled from open tabs; multiple suggestions require a choice. Select **Discover on GitHub** to initiate read-only discovery. With a saved token it lists the repositories available to that token; without one it searches public repository names using the available project name or prefix. A project URL slug or prefix is a search hint, not proof. Name-matching repositories are inspected first; if none match and actual open package IDs exist, accessible listed repositories are inspected for those IDs. The searched scope is shown, and another listed repository or a manually entered owner/repository, branch or JSON path can be checked explicitly.

Discovery inspects JSON paths on the repository's default branch (or the explicitly entered branch), prioritizing likely queue filenames. It validates compatible collections, unique IDs, observed package matches and field value types; it supports nested collections, root arrays and keyed objects. A pattern-only match is distinguished from a match to a currently open package ID. A unique verified schema immediately fills the editable draft, without a second apply button. Incomplete discovery results, including unsuccessful repository/tree or JSON reads, require explicit schema selection rather than asserting uniqueness. With several candidates in a complete search, shared verified fields are filled and differing schemas require selection; unresolved optional mappings remain individually selectable without blocking the other fields. A demonstrated conventional role code paired with a descriptive role_name resolves to the code; other ambiguous role mappings remain editable. Missing fields are left editable. The proposal displays actual matched IDs and observed statuses, including statuses outside the existing status map. Status classifications are not inferred. Blank optional mapping names use the existing profile defaults on save, so review any unverified fields before saving. Existing runtime ID equality is preserved; incompatible lowercase queue IDs are not proposed.

Review the automatically filled draft and any unresolved choices, then **Save** explicitly. If a schema is still unresolved, select a verified schema or explicitly confirm manual configuration on save; an empty collection denotes the JSON root, not an automatic choice. Nothing is saved or activated by discovery itself, and new profiles keep automatic registration and start off by default. Local suggestions make no GitHub request until the user chooses discovery. Cancellation stops further requests and ignores any outstanding result; an already issued GET can finish. Editing or switching the draft during discovery invalidates stale results. Manual field edits are retained during automatic fill; explicit repository/schema selection may replace repository identity fields. Discovery evidence stays visible after successful prefill. Failed reads, permission denial, malformed JSON, truncated trees and rate-limit errors are not evidence of compatibility. Existing GitHub permission and shared backoff apply; a large repository may take many GET requests, and incomplete search results do not prove absence. No queue document contents, credentials or conversation titles are returned by the discovery worker; only schema metadata and matching package IDs are used in the local preview.

For this example, configure the collection as `packages`, the ID field as `id`, the status field as `status`, the dependency field as `dependencies`, and the work-package ID as `EX-002`. Arrays of objects and maps keyed by ID are supported, including root-level arrays.

Explicit states mapped to readiness or stopping take precedence over dependency-derived readiness. Dependencies are evaluated for waiting states. The default completed dependency states are DONE and INTEGRATED. Unknown or ambiguous states do not establish readiness. A closed issue takes precedence over a queue state; when only an issue is configured, its labels are mapped to states.

Requests to identical endpoints are consolidated within a check cycle. Monitoring and discovery GET requests are serialized and honor GitHub Retry-After and rate-limit reset headers. The observed backoff deadline is persisted locally across worker restarts; manual monitoring and discovery checks respect it. The dashboard shows the last successful request, last successful check per agent, actionable errors, and the next permitted request time. A rate-limited or failed check cannot establish readiness; previously observed readiness does not authorize a new send. Choose appropriate intervals for the number of unique endpoints and GitHub API limits. The separate optional unauthenticated release check is not a work-package readiness check.

## Project intelligence

The **Project intelligence** panel provides an explicitly requested, read-only snapshot of a configured project's GitHub queue. Select a project and choose **Load queue**. The snapshot time, queue status counts, review backlog, dependency IDs and packages without a matching non-archived tracked conversation are displayed separately from the live conversation state. A failed load is not presented as a fresh snapshot. Queue reads reuse the configured repository contents endpoint and existing GitHub backoff handling; no additional permissions are required.

Issue links use the configured issue field and, when available, the tracked package's issue number. PR links use the queue row's `pr` field. Positive integer references or canonical same-repository GitHub URLs are accepted. Missing, invalid and conflicting references or duplicate package IDs are explicitly identified; a validated metadata link does not assert that the remote object exists. No extra issue or PR request is made just to verify a link.

The local history panel counts recorded confirmed sends (automatic, manual and explicitly acknowledged), not completed responses. Reservations and unconfirmed attempts are excluded. Filter by project and inclusive UTC date range; daily counts are grouped in UTC. Historical project and conversation attribution is inferred from the current inventory because retained history does not contain stable project or conversation identifiers. Ambiguous or unavailable project matches remain unknown. Send-to-send intervals are inferred and include waiting time. Where both busy and subsequent cooldown/ready observations exist, the panel separately reports elapsed time between those recorded observations; this is not the exact generation duration. Explicit interruption boundaries invalidate timing pairs.

**Export CSV** downloads the currently selected history window and project filter from local metadata only: UTC time, project label, attribution, package ID and normalized event type. It does not include credentials, conversation URLs or titles, raw event reasons, prompt text or response content. Spreadsheet formula prefixes are escaped and fields are quoted. No new history storage schema is required; retained history, including its limitations, is preserved.

## Conversation monitoring

The dashboard identifies conversations by their conversation ID and displays the current Chrome tab title, work-package ID, role and project name. If a tab is closed, the last known title is retained locally.

Monitoring is based on open tabs, not on the ChatGPT sidebar. It does not open conversations automatically. Chrome alarms run approximately every 30 seconds; exact timing is not guaranteed. Background monitoring depends on Chrome keeping the relevant tabs available.

### Explicit bulk addition

Use **Add by profile**, select a saved project profile, scan and choose conversations, then **Add selected**. The worker rechecks the selected conversation and package identities, current saved configuration, queue and issue state. Duplicate or changed conversations are skipped. The result reports actual started, stopped and skipped records with reasons.

With profile auto-start and global automation enabled, explicit bulk addition starts monitoring even when a package is waiting, partial, in an unknown status or its current GitHub check fails. If the queue becomes unavailable after a successful scan, the previously scanned role/issue metadata can initialize monitoring only when it still matches the saved profile and the selected tab identity; prior readiness is never reused. If either auto-start or global automation is disabled, newly added records remain stopped. Existing explicitly mapped stop states and closed issues retain their stop semantics. Single-conversation Add and unattended registration are unchanged. Starting monitoring does not submit a prompt: each later normal monitoring cycle still requires its own applicable GitHub and continuation-signal checks.

### Automatic registration

In **Conversation profiles**, enable automatic registration for a repository-backed profile and, optionally, automatic monitoring start. Both options are off by default for existing profiles. Open tabs are matched by the profile's project ID and work-package pattern.

With both options enabled, an eligible conversation is registered and monitoring starts only after GitHub confirms an explicitly mapped ready state and an open issue, if configured. WAITING is deferred until ready. With registration alone enabled, eligible conversations, including WAITING, are added in a stopped state.

Ambiguous matches, duplicate work packages, unavailable GitHub status and terminal states are not automatically selected. Manually removed conversations are excluded until explicitly added again.

The **Discovered, not yet registered** section shows unregistered discovery candidates with their conversation title, package ID, project, last observed GitHub status and eligibility reason. A waiting package appears here without becoming an active agent. The section reflects the last registration scan and uses the existing GitHub responses; it does not make additional API requests. Rows disappear when the candidate is registered, no longer matches an enabled profile, or is no longer available as an unambiguous open tab. A missing row does not establish that a tab was never seen: excluded, duplicate, unavailable or ambiguous tabs may be omitted by candidate selection.

### Automatic reactivation

Agents stopped because of `GH_STOP` or `ISSUE_CLOSED` remain eligible for read-only GitHub checks. An explicitly mapped ready state and an open issue, where configured, can restore monitoring. The event is logged as `AUTO_REOPENED`.

Reactivation preserves the agent ID, settings, cycle count, history and previously reserved signals. Manual Stop or Pause, uncertain sends, cycle limits and removed or never-started agents do not trigger automatic reactivation. Global Stop cancels pending reactivation of existing agents; future registration is configured separately in project profiles.

Reactivation itself does not send a message. The normal continuation conditions still apply, and a fresh valid signal is required. Previously used signals are not reused. A legacy record or ambiguous prior signal may require a new manual instruction.

## Continuation and limitations

See [AGENT_PROTOCOL.md](AGENT_PROTOCOL.md) for the continuation protocol. The signal is intended only for specific permitted, unblocked work. It must not be used to retry a refused operation, bypass a platform restriction, exceed a quota, or substitute for required user confirmation.

The extension supports a manual mode and an optional signal-gated mode. It checks GitHub when configured and waits if the required signal or status is unavailable. It does not call internal ChatGPT APIs, force disabled controls, or automatically approve confirmation dialogs. Uncertain sends are not automatically retried. Recognized dialogs, alerts and existing user drafts pause execution. A conversation paused because of an unsent draft continues read-only status checks on the existing monitoring interval, including when global automation is disabled. A verified empty, idle composer restores the existing monitoring lifecycle automatically when global automation is enabled and no competing conversation exists. The following ordinary check still requires the existing GitHub, identity, signal, delay and cycle checks; draft clearance alone never authorizes a send. Busy, unavailable or ambiguous observations do not restore monitoring. An alert converts the temporary draft pause into an unresolved alert pause. Explicit Pause (including during a temporary draft pause) or Stop cancels automatic recovery. An alert or confirmation dialog is an unresolved user-review condition, not a timeout. Manual Pause/Stop and other execution pauses retain their existing behavior. For ordinary monitoring checks, the dashboard also distinguishes an explicit downloadable-artifact DOM indicator, an unverified response body and unknown response structure. These are local categorical diagnostics, not completion or signal evidence; unsupported artifact layouts may not be recognized. No file names, URLs, contents or transcript text are collected by this diagnostic. The recognized grouped document resource layout is validated by its preview and download controls, corresponding filename/type metadata and group structure. Only its positively identified UI metadata can follow a genuine standalone marker; additional authored prose, ambiguous bodies, unknown layouts and widget-only markers do not establish eligibility. Resource labels are compared locally and are not persisted or returned. Existing execution controls and stable turn identity remain unchanged. Review unverified responses in the conversation.

Conversation response text is not stored or transmitted to external systems by the extension. Settings and event history are stored locally in Chrome.

The extension cannot guarantee correct model behavior or recognition of every future UI change, refusal, quota or confirmation request. OpenAI has not been confirmed to expressly authorize this form of web-interface automation. Applicable service terms, including restrictions on automated extraction and circumvention, remain in effect. See the [OpenAI EU Terms of Use](https://openai.com/policies/eu-terms-of-use/).

## Local development and testing

The project uses JavaScript modules and has no npm dependencies. Run the Node.js unit tests locally with a Node version providing global Web Crypto (Node 20+; Node 18 requires `NODE_OPTIONS=--experimental-global-webcrypto`):

```sh
npm test
```

Additional Python/Playwright tests are in `tests/`. They use synthetic DOM fixtures and simulated interfaces, not live ChatGPT conversations. Historical browser tests did not establish full live extension integration. A full live test with 15 simultaneous conversations remains unverified.

No GitHub Actions workflows are included. CI is intentionally not used for this repository.

## Configuration portability (0.4.0 development candidate, not released)

- Standard JSON export contains project and general profiles, language and theme. It does not include credentials, monitored conversations, history or login sessions. Import validates the version and fields, previews added/changed profiles, and merges by profile ID; omitted existing profiles are retained.
- Password-encrypted local backups additionally offer explicit inclusion of the user's own GitHub credential. Encryption uses AES-256-GCM, a fresh 96-bit nonce and 128-bit salt per backup, and PBKDF2-SHA256 with 600,000 iterations. Creation requires at least eight characters; a longer unique password is preferable. Without the original password or an explicitly remembered Drive password on this installation, the encrypted backup cannot be decrypted. The encrypted backup does not restore active monitoring state or ChatGPT sessions. Credential restoration requires a separate selection, and the token value is not shown in the preview.
- The profile editor supports a simple case-insensitive prefix of variable length and advanced regular expressions. Unknown, unambiguous numeric work-package prefixes in open conversation titles generate local informational suggestions only. Setup requires explicit save; dismissal is reversible. Applying a prefix replaces the draft expression only when explicitly selected.
- Version checking is manually initiated against the latest public stable GitHub release and, independently, the A06-maintained approved test-build record. Explicit source ZIP downloads are available; nothing is checked, downloaded or installed on a background schedule.

### Manual updates for the existing unpacked development installation

The Updates panel reports the installed manifest version and, when explicitly marked in the local manifest, the declared exact commit. **Check version** reads the latest public stable GitHub Release and the separate `approved-test-build.json` record on the project's main branch using only the existing optional GitHub API permission and no stored token. A missing catalog is not an approval; a null record means no approved test build. A06 alone maintains the record after explicit approval of the exact candidate. A main commit, a PR, or a development version alone is not approval. The approved commit's MV3 manifest is checked for its AgentMason name and matching version.

The record format is `{"schema":1,"approved":null}` when there is no approved test build. For an explicitly approved build, `approved` is an object containing `version` (actual manifest version), `commit` (full lowercase 40-character commit SHA) and `approval` (the corresponding issue or issue-comment URL in this repository). Do not populate the record simply because a build is integrated. D-013 remains in force; a test approval is not a public release. The initial record is empty.

An explicit **Update – download source ZIP** action rechecks the selected source. It opens only the project's GitHub source archive for the verified stable release tag or exact approved test SHA. If approval changes, metadata is invalid or verification fails, the previous offer cannot initiate a download. GitHub serves the source archive, not a Windows installer or signed Web Store package. Browser navigation is not confirmation of completed download; consult Chrome Downloads for the actual result. This flow does not modify any local source files, call runtime.reload or request an install. For a stable release, consult its release page for any separately provided official distribution asset.

For an unpacked Windows test installation, use the following supported manual procedure. Do not remove the extension or load a second copy.

1. Pause work at a safe point, disable active automation if needed, back up the original extension folder and export configuration with the existing backup feature. A folder backup does not include Chrome local storage; a configuration backup does not necessarily include all runtime history or credentials. Record the original Chrome extension ID, version, original folder and current local state privately. Keep any local OAuth manifest/configuration outside the repository.
2. Extract the explicitly approved source ZIP into a separate staging folder. Confirm the archive's exact approved SHA or stable release tag, candidate manifest and file set. Do not use a moving main-branch ZIP or an unrelated archive. A test SHA label is a declaration of the manually verified source, not a cryptographic measurement of installed files.
3. Before replacing files, prepare a candidate manifest from the *candidate* manifest, retaining the existing public key (if present) and the approved local OAuth configuration. Follow the private OAuth preparation procedure below and verify the extension ID against the existing registration. Do not replace the candidate manifest with the entire old manifest or silently discard its local identity/OAuth fields. For an exact test source, set the candidate manifest's optional `version_name` to its actual numeric manifest version followed by ` (test FULL_SHA)`, where FULL_SHA is the verified 40-character commit. For example, using a fictional SHA, `0.3.14 (test aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa)`. Omit this marker when the source identity is unknown. Never publish the locally configured manifest.
4. With Chrome closed (or the unpacked extension disabled), replace the source files in the *original* extension directory using the staged candidate and prepared manifest. Keep the directory path unchanged. Do not clear the browser profile or extension storage. Do not overwrite or delete unrelated local files. Reopen Chrome, enable the same extension if disabled, and use **Reload** in `chrome://extensions` as necessary. Reload alone cannot replace source files.
5. Verify the same extension ID, candidate manifest version and declared test SHA, profile settings, credentials (without displaying them), conversation inventory and history, and local OAuth configuration before resuming automation. A successful download is not successful installation. If validation fails, keep automation stopped, close Chrome and restore the original backed-up source folder contents and original manifest at the same path; reopen/reload and verify the previous ID and state. A source rollback is not a storage rollback: schema migrations can make old versions incompatible. Review migration/rollback compatibility before applying a candidate and retain the independent backup. Do not assume uninstall/reinstall will preserve data.

Chrome documents [loading and reloading an unpacked extension](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world) and [supported distribution mechanisms](https://developer.chrome.com/docs/extensions/how-to/distribute). Store-managed installations are updated by Chrome independently of this source download panel. On Windows, self-hosted packed distribution requires enterprise policy. The separately approved AM-025 Windows native-host follow-up adds an optional direct installation route described below. Live Windows installation and rollback have not been independently accepted. The reproducible isolated Chromium lifecycle check is `python tests/unpacked_update_lifecycle.py BASE_SHA CANDIDATE_SHA` (Playwright, Chromium and a display; use xvfb-run on headless Linux). It tests staged exact Git archives and a fictional local OAuth manifest at the same unpacked path, not network download or Windows installation.

### Optional user-level Windows native updater (development candidate)

This route is intended only for the existing unpacked Windows test installation. It requires the user to install a local native host once. It does not install a service, task, startup entry, elevated process or machine-wide registration. No background update checks or native requests are scheduled. The extension requests the optional nativeMessaging permission only when the user explicitly uses a native action. The existing ZIP/manual path remains available, independently of the host.

**Prerequisites and setup (only after the exact candidate has been explicitly approved for testing).** Use an ordinary, non-elevated Windows account with a writable local extension directory and writable parent, writable LocalAppData, permission to execute the locally compiled host, and the .NET Framework 4.x C# compiler and required assemblies. Chrome must permit user-level Native Messaging and local unpacked installation. Follow any applicable organization policy; do not change PowerShell execution policy, AppLocker, Chrome policies or registry policy values to make the updater run. If any requirement is unavailable, the native path is blocked and manual updating remains supported.

1. Initially install the approved updater-capable source using the preceding manual procedure at the existing extension path; preserve the local identity and OAuth fields. Confirm the actual extension ID and path in Chrome's extension manager. Back up the directory and separately export configuration. Finish in-progress work before performing an update.
2. From the exact approved source, open a **non-elevated** Windows PowerShell window in the source directory. Use the actual observed path and extension ID (the example below is fictional). Review the script and enter INSTALL only if the binding is correct.

       .\native\windows\Install-UserUpdater.ps1 -ExtensionDirectory 'C:\Users\Example\AgentMason' -ExtensionId 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'

   The script checks the target/parent write access and local manifest. It compiles the bundled C# 5 sources with the installed framework compiler and embeds an asInvoker executable manifest. It stores the host executable, configuration and host manifest in the current user's LocalAppData\AgentMasonUpdater directory, and registers com.agentmason.updater only in the current user's 32-bit registry view under HKCU\Software\Google\Chrome\NativeMessagingHosts. Chrome reads that view first. The host manifest permits exactly the supplied Chrome extension origin; the executable also validates Chrome's caller origin and uses only the configured original path. If an existing manifest public key is present it must match the observed ID. A path-based ID is bound to the user's observed existing path and ID, not guessed from a version string. No credentials or OAuth account details are sent to the host. A successful registration write does not establish that Chrome or OS policy permits execution.
3. In the dashboard select **Check local updater** and allow the optional permission if desired. An unavailable host, permission rejection, compile failure, blocked registry write or blocked execution is not a successful installation. Keep the ZIP path; do not elevate or bypass policy.

**Update and verify.** Click **Check version**, then **Update** next to the desired stable or separately approved test candidate. This explicitly starts one Native Messaging request. The host has no generic command, arbitrary URL or browser-profile operation. It independently reads the fixed project release/catalog and resolves a full SHA; for test builds it also compares the approval reference shown in the dashboard. It checks the public commit tree and verifies each runtime file in the exact codeload archive against its Git blob hash. It stages the current supported extension runtime layout (root JS/HTML/CSS, manifest, icon and supported assets), preserves unrelated local files and approved local key/OAuth fields, and revalidates the selected offer immediately before replacing the directory. Obsolete files are removed from the staged copy only when the prior declared commit tree verifies their bytes; otherwise use the manual path after reviewing the local files. Unknown future source layouts require manual review. Documentation, tests, coordination, server and helper source are not automatically installed as runtime files; the native executable itself is not self-updated.

The host journals the transaction in LocalAppData and moves the original directory to a sibling .agentmason-TRANSACTION.backup before moving the verified staged copy into the original path. Both moves are required; a failed second move attempts to restore the original path. This is a staged two-rename operation, not a single atomic filesystem exchange. A crash, antivirus or Chrome file lock can leave a recovery-required state. Local Chrome storage remains in the same browser profile; it is not read, modified or backed up by this host. The manifest's version_name declares the verified full SHA (test or stable); it is not a continuous integrity measurement of every installed byte.

A **files installed** response is not a loaded or accepted extension. Review the displayed backup and choose **Reload extension** explicitly, or use Chrome's extension manager. Reopen the dashboard, choose **Check local updater** again, compare the declared disk and running version/SHA and verify the same extension ID, profiles, credentials, history, inventory and local OAuth functionality before resuming work. If the candidate predates the native UI/permission, use Chrome's extension manager and the manual verification path instead. A status with both exact commits unknown establishes only a numeric version match. A communication error is an uncertain outcome, not proof that no files changed; check status before trying again.

**Rollback and recovery.** When the completed transaction and its backup are available and the running and disk builds match, explicitly choose **Restore previous files** to restore the last source directory. The displaced candidate is retained in a sibling recovery directory. Reload and verify again. Source rollback does not revert Chrome storage migrations. Preserve an independent configuration backup. If the dashboard reports an incomplete transaction, a missing path, invalid manifest or uncertain outcome, stop further update/reload actions. Inspect the local transaction journal, original path and the displayed stage/backup/displaced directories with Chrome fully closed. Preserve all recovery copies; use the verified original backup to restore the original directory path, not a second extension installation. If the original is already restored, verify it before retrying. Do not delete the journal merely to bypass recovery: retain a copy and review the exact transaction with the maintainer before clearing or reconciling its record. Old backup folders are not automatically deleted. These directories can contain private local files; never publish them.

**Unregister or reinstall the helper.** From approved local source, run native\windows\Uninstall-UserUpdater.ps1 in the same ordinary account. It checks the exact HKCU registration and refuses an active native transaction; it unregisters only that host and removes its executable/host manifest. It retains the config, journal, extension, Chrome data and backup directories. Reinstall can reuse retained local records only for the same path and extension ID after the previous registration/executable is removed. If partial setup or uninstall fails, inspect the exact user registration and files rather than remove unrelated keys or elevate. Revoke the optional extension permission in Chrome if no longer needed.

The official [Chrome Native Messaging documentation](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging) describes user-level registry location, exact allowed origins, protocol framing and execution errors. The portable core fixture tests compile with C# 5 and run on Mono; the dashboard fixtures use synthetic Native Messaging responses. Real Windows compiler availability, HKCU registration, policy enforcement, native execution, directory replacement while Chrome is running, live reload, uninstall/reinstall and actual owner data/OAuth validation remain separate acceptance checks. No stable release or approved test build is published by this implementation.

### Cloud portability implementation status and release prerequisites

The development branch contains a manual encrypted-snapshot transport, a manual backup/restore workflow and pure three-way merge/synchronization planning for profiles and preferences. Manual snapshots are separate newly created files in Drive application data, not replacements of existing snapshots. Manual restore has explicit preview/apply and cancellation independent of automatic sync. Independent fields merge; conflicting edits and delete/edit conflicts require a choice. First synchronization with differing configurations requires an explicit initial choice; a missing remote after prior synchronization or an invalid combination of edits is not silently overwritten. The synthetic-tested sync runner binds an encrypted common base to the authorized account and remote revision. It uses immutable encrypted revision files in a separate appDataFolder namespace, leaving manual snapshots independent. It rechecks local and remote state before uploading and verifies the resulting head before a transactional local commit. Concurrent appends preserve both branches and return a fork status rather than choosing a winner. Incomplete searches and failed revision reads are errors, never an empty journal. On a subsequent synchronization the runner can reconcile all remote heads against their common ancestry, preserve independent edits and request an explicit per-revision choice for divergent values. If no unique common ancestor exists, it requests choices rather than inferring a base. It rechecks the entire reviewed fork before appending one immutable multi-parent revision, then verifies the resulting head before local commit. The original v1 records remain readable; a v2 merge record requires the updated reader. Real-world consistency/scaling remain outstanding. The dashboard and worker now connect the manual workflow to a manifest-gated Chrome Identity adapter. It requests the approved Drive app-data scope, identifies the candidate account using Drive about.get and requires explicit confirmation before listing, uploading or restoring backups. Account selection and consent behavior on stable Chrome remain unverified: the Chrome default candidate is not an arbitrary-account picker. A test OAuth client has been reported by the owner; the public development manifest remains unconfigured. A separate local test manifest must be prepared and verified against the existing installation identity. Local disconnect removes cached access tokens where available; it does not revoke the server-side consent grant. On an explicit HTTP 401, the adapter removes the invalid cached token and requests a replacement noninteractively, using the Chrome Identity API. Before retrying the original request once, it verifies the same confirmed Drive account through about.get. Concurrent requests share one renewal; a failed renewal, account mismatch or second HTTP 401 requires reconnection. HTTP 403 responses and ambiguous network/write failures are not retried. Disconnect during renewal cannot reactivate the session. The separate versioned cloud payload projects profiles and preferences by default. GitHub credential, conversation inventory metadata, event history and statistics are individually opt-in. Projection excludes active monitoring/dispatch state, tab identifiers, login sessions and conversation contents. The preview describes selected categories without showing the credential value. The manual workflow accepts both the original encrypted local backup and the versioned cloud payload. Category selection precedes a fresh preview and explicit apply. Inventory restoration preserves existing conversations and reports duplicate packages; newly restored records without an enabled auto-start profile are stopped; records matching an enabled auto-start profile remain in portable inventory until the existing registration scan finds their open conversation and confirms eligibility. Event history merges matching event multiplicity, and imported statistics are held as separate informational snapshots in restoredStatistics, never overwriting active cycle-control state. The dashboard displays imported historical statistics separately from live counters. The cloud-payload planner now merges selected optional categories, independently changed inventory/statistics records and event-history multiplicities; overlapping edits require explicit choices. Credential conflict summaries contain presence/absence only, not credential values. An omitted category is not a deletion request: deselected remote categories are preserved, and missing previously synchronized categories require explicit selection reconciliation. The runner and Drive journal transport are connected to the worker and manual synchronization controls. A local transaction adapter now compares the projected local state and the account-specific encrypted base, validates that the planned result can be represented exactly, and saves the new state and encrypted base together through a single injected transaction. The runner accepts a preflight adapter before remote append. The explicit cloudSyncRun worker command now constructs the account-bound runner and local transaction adapter using the existing serialized worker storage queue. Resolved synchronization plans apply exact profiles/preferences and selected event history; the validated manual restore implementation handles the remaining selected data. Resolved statistics are stored as informational snapshots separate from live agent counters, with a baseline of the current live counters. Subsequent local counter changes replace the corresponding portable snapshot record; unchanged live counters cannot overwrite a restored record or reintroduce a removed snapshot. These are snapshots, not aggregate cross-device cycle counts. Manual statistics restore preserves unrelated portable records. Resolved inventory is stored as exact portable metadata with a baseline of current local inventory. Existing monitored agents are not edited or removed by synchronization, and new records matching an enabled auto-start profile are left available for the existing registration scan, which starts eligible open conversations after the normal GitHub READY and issue checks; other newly materialized records are stopped. No browser tabs are opened by the restore. Duplicate packages remain portable metadata only. Subsequent local metadata edits and removals are reflected in the portable inventory. The bilingual dashboard displays the synchronized inventory separately from monitored agents. The exact projection is still checked before publication. Synchronization conflict choices now require an opaque, in-memory review ticket tied to the exact local projection, encrypted previous base, remote head (or all fork records), confirmed account and selected categories. Stale, replayed or cancelled reviews are rejected, and the next review retains only explicitly accepted choices. Initial conflict summaries exclude credential values. The bilingual dashboard provides explicit conflict review controls, including per-head choices for fork conflicts; a subsequent local-versus-cloud review retains the accepted fork decisions. Automatic configuration synchronization is opt-in for the current browser session: a successful initial synchronization unlocks it, and successful explicit settings changes schedule a coalesced synchronization. The automatic-sync unlock (password and selected category flags) is retained in trusted extension storage.session memory, not storage.sync, cloud backups or status responses. Independently, the user may explicitly opt into local password remembrance as described below. After a worker restart, the extension requests noninteractive authorization and verifies the exact previously confirmed Drive account before restoring the unlock. If this fails, the unlock is cleared and explicit reconnection is required. Browser restart, extension reload, disable or update clears session storage; the user must unlock again. Conflicts or errors stop automatic synchronization without selecting a winner or repeatedly retrying. Disabling clears pending work; an already executing request may finish. Manual synchronization can use the unlocked session, and manual backup and restore do not require automatic synchronization. Monitoring ticks and synchronization-origin storage writes do not trigger automatic synchronization. Live OAuth/dashboard acceptance remains outstanding. Fork review and publication require synthetic integration and live acceptance evidence. Immutable journals retain all revisions. Each synchronization execution re-lists the complete Drive journal before planning, before publication and before local commit. Within that execution, unchanged files with the same Drive ID and version reuse their downloaded encrypted envelopes, and identical envelopes reuse their authenticated decoded records; missing version metadata forces another download. Drive's version field is documented as increasing on server-side file changes (see the [Drive file resource](https://developers.google.com/workspace/drive/api/reference/rest/v3/files)). Decryption is processed in batches of four. Caches are discarded when the execution ends; no new persistent cache or retention/deletion policy is introduced. A fresh execution still reads/decrypts the complete graph, and long-running performance and retention behavior require validation before release. Synthetic workflow/merge/planning and payload tests do not establish live acceptance.

#### Remembering the Drive backup password (optional)

The Drive panel offers an unchecked-by-default **Remember password on this device** checkbox. After a successful backup upload, restore preview, or synchronization with this choice enabled, AgentMason stores the password and confirmed Drive account ID in a separate `chrome.storage.local` key, restricted to trusted extension contexts. The value is not encrypted by an OS credential vault and may be readable by someone who compromises the local Chrome profile or trusted extension context. Do not enable this on an untrusted or shared profile. The password is not displayed, returned in status messages, synchronized, or included in exported configuration or backup payloads. Encryption of backup files remains unchanged.

A blank Drive password field uses the remembered password for the matching confirmed account. A newly typed password takes precedence; a failed operation does not replace the remembered password. Unchecking the checkbox or clicking **Forget password** (available even without Drive authorization) removes the saved credential, clears the dashboard password fields and pending review, and disables the automatic-sync unlock. An explicit disconnect or confirmation of a different account also clears the previous credential. Forgetting the password does not delete encrypted backup files. If local cleanup fails, the UI reports incomplete removal and allows retry. Account confirmation storage failure rolls back the active connection; disconnect attempts account/session and credential cleanup independently. Before clearing a disconnected session, the extension records a non-secret pending-cleanup marker in trusted session storage (trusted local storage is the fallback if the session write fails). Pending cleanup survives worker recreation and blocks both account and automatic-sync restoration until cleanup succeeds. No password, OAuth token or account identifier is included in this marker. If neither marker storage nor removal is available, durable disconnection cannot be guaranteed: the UI reports that limitation; retry disconnect and fully quit the browser if storage remains unavailable. No claim is made that an unsuccessful Chrome token-cache removal revokes the Google consent grant.

A confirmed Drive account can be recovered after MV3 worker suspension using the account ID in trusted browser-session storage and noninteractive Chrome Identity verification of that same account. No token or backup password is saved in this account-session record. After browser restart, confirm the account again; remembering the password does not grant authorization or enable automatic sync. If the worker loses a pending restore preview, create a new preview before applying. Restore feedback is shown directly beside the restore controls, including progress, success, wrong-password, connection and expired-preview messages.

Before enabling Drive in an official distribution:

1. The maintainer must establish the official extension ID and developer-managed Google Cloud OAuth registration, enable Drive API, and configure the consent screen and registered client. End users must not create their own Cloud project. No client secret belongs in distributed extension source.
2. Restrict authorization to the approved `https://www.googleapis.com/auth/drive.appdata` scope and the necessary Google API origin. The release manifest must match the validated identity flow; no unrelated permissions. The current development manifest intentionally has no invented client ID or unapproved Drive permission.
3. Validate explicit account selection on stable Chrome. The documented `getAuthToken` default may select the primary or first web account; `getAccounts` is Dev-channel-only. Do not treat this default as explicit user selection. The candidate-confirmation adapter remains unavailable in the unconfigured development manifest. Validate that the official flow meets the owner's explicit account-selection requirement before enabling it in a distributed build.
4. Test extension identity migration before distributing a different ID. Chrome extension storage is scoped to its identity; retain the old installation until configuration and separately approved local data have been verified in the new installation. Do not silently erase the old installation or assume an export of profiles migrates all history.
5. Verify the implemented account-confirmation and manual category workflows, and verify the implemented opt-in automatic synchronization across worker suspension and browser restart, and establish server-side consent revocation requirements. Automatic synchronization must stay disabled until explicitly enabled. Manual restore must use the existing preview and explicit apply flow with automatic sync disabled.
6. Verify real account consent, encrypted app-data upload/download, cancellation, concurrent edits, revocation, offline behavior and upgrade compatibility using supervised synthetic data. Review current OAuth distribution requirements and any quotas or costs before release. No live OAuth or Drive acceptance is claimed.

Official technical references: [Chrome identity](https://developer.chrome.com/docs/extensions/reference/api/identity), [OAuth manifest](https://developer.chrome.com/docs/extensions/reference/manifest/oauth2), [Drive application data](https://developers.google.com/workspace/drive/api/guides/appdata), [Drive scopes](https://developers.google.com/workspace/drive/api/guides/api-specific-auth).

### Private OAuth test configuration (existing unpacked installation)

The owner has reported that the test Chrome Extension OAuth client, Drive API and External/Testing consent are configured (see issue #22). The public manifest intentionally excludes owner-specific test IDs. This is not a request for end users to create their own Cloud project.

1. In Google Auth Platform > Clients, verify that the existing test client belongs to the intended project and is of type Chrome Extension. Compare its registered extension ID against the ID shown for the existing installation in Chrome. The client ID alone does not establish this pairing.
2. Keep the existing installation directory and any existing manifest public key. Update only to the exact candidate being tested; do not uninstall or load a second copy as a substitute for in-place migration. Keep the following JSON outside the repository, using the observed values (the example is fictional):

```json
{
  "clientId": "123456789-fictional-test.apps.googleusercontent.com",
  "registeredExtensionId": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "installedExtensionId": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
}
```

3. Generate a separate local test manifest from the exact candidate manifest (including its existing public key, if any):

```sh
node scripts/prepare-drive-test-manifest.mjs manifest.json /private/test-oauth.json /private/generated-manifest.json
```

The helper adds only the identity permission, the optional Google API host permission and the approved Drive app-data scope. It checks the supplied identity pair and an existing manifest public key if present; it does not invent a key, query Google Cloud, or overwrite files. A path-based unpacked ID must still be verified in Chrome. Install the generated manifest only in the original installation directory for the supervised test; do not commit it, publish it, or use it for the official distribution. Recheck the ID after reload before connecting Drive.

4. With automatic sync disabled, connect Drive in the dashboard, inspect the candidate account and explicitly confirm it. Use a user-chosen test recovery password and synthetic configuration for a manual encrypted upload, list, preview, cancel and apply. Verify that only the chosen categories are restored, and that no live monitoring or unrelated data changes. Then verify opt-in synchronization, worker suspension and browser restart separately. Record the exact candidate SHA, identity match and outcomes (PASS/FAIL/BLOCKED/NOT RUN), without publishing the private IDs, account details, passwords, tokens or local data.

Official Web Store identity, distribution configuration, migration and supervised live acceptance are still separate release prerequisites.

## Version history

### 0.3.27 — Optional developer dashboard view (development build)

- AM-033 PR #60: default-off Developer mode in the header hides technical sections below the conversation table, preserves actionable notices and settings, and remembers the local display preference. Independent focused QA passed (79 Node tests, 57 synthetic Chromium scenario groups and isolated browser restart checks). Full combined regression and owner PC acceptance remain outstanding.

### 0.3.26 — Document cards and compact conversation rows (development build)

- AM-027 PR #56: recognize the observed resource-card layout in synthetic fixtures; default additional delay is zero, with one-time migration of stored 10-second values to zero. Other custom delays remain unchanged. Independent focused QA passed; actual owner document-card behavior and in-place upgrade migration remain unverified.
- AM-032 PR #58: title-only collapsed conversation rows, identity details under the existing information toggle, and localized Waiting for a new response label. Independent focused QA passed. Combined regression and owner PC acceptance remain outstanding.

### 0.3.25 — Conversation-first dashboard development build (not released)

- AM-031 PR #55: conversation-first dashboard, summary metrics below the conversation list, and a separate settings view. Independent focused offline QA passed (119 native tests, 53 synthetic browser scenario groups, isolated smoke/native binding/cloud restart). Restore native updater source-layout compatibility by placing [AM-030 troubleshooting documentation](coordination/am-030-alert-diagnostics.md) in the existing supported coordination directory. Combined regression and owner PC update remain unverified.

### 0.3.24 — UI alert diagnostics development build (not released)

- AM-030 PR #53: categorical UI_ALERT observations for troubleshooting. Independent focused offline QA passed; original owner-specific cause and functional correction remain unverified. No blocking selector or continuation policy changed. Full combined regression and owner PC observation outstanding.

### 0.3.23 — Compact dashboard development build (not released)

- AM-029 PR #51: compact per-conversation status details and automatic profile dialog closure after successful save. Independent focused offline QA passed (102 native tests and 52 synthetic browser scenario groups, plus isolated browser smoke). Full combined regression and owner PC acceptance remain outstanding.

### 0.3.22 — Automatic availability archive development build (not released)

- AM-028 PR #49: automatically archive unavailable conversation tabs and restore matching conversations when reopened. Independent focused offline QA passed, including explicit Pause preservation. Owner PC live testing and combined regression on the new candidate remain outstanding.

### 0.3.21 — Windows updater setup development build (not released)

- AM-025 PR #46: independently reviewed standard-user executable setup and framework compatibility corrections. Owner reports Windows helper registration and Chrome native status PASS. Actual catalog-based update, reload, rollback and data preservation remain unverified. Includes AM-027 correction; combined regression pending. No approved catalog entry or stable release.

### 0.3.20 — Draft recovery development build (not released)

- AM-027 PR #47: automatic restoration of existing monitoring after verified temporary draft clearance and corrected attachment-bearing response observation. Independent focused offline QA passed; owner PC and combined regression remain outstanding. No approved catalog entry or stable release.

### 0.3.19 — Monitoring diagnostics development build (not released)

- Integrate AM-027 read-only observation of draft-paused conversations and artifact-related diagnostics. Independent focused offline QA passed on PR #45. Execution controls and parsing are unchanged; automatic continuation after drafts or attachments is not fixed or accepted. Combined full regression and owner PC retest remain outstanding. No stable release or approved update catalog entry.

### 0.3.18 — General profiles and updater diagnostics development build (not released)

- Integrate general conversation profiles without mandatory GitHub configuration (AM-026) and Native Messaging API availability diagnostics (AM-025). Independent focused QA passed on both recorded PR heads. Combined full regression, owner PC acceptance and Windows native updater installation/rollback remain outstanding. No stable release or approved update catalog entry.

### 0.3.17 — Profile setup and bulk monitoring development build (not released)

- Integrate AM-023 verified draft prefill and selected bulk-add monitoring preference correction. Independent focused offline QA passed on PR #40; owner PC and combined regression remain outstanding. No approved update catalog entry or stable release.

### 0.3.16 — Native updater development build (not released)

- Integrate the independently reviewed Windows user-level updater (AM-025). Offline QA passed at the recorded PR head; actual standard-user Windows installation, update and rollback remain unverified. No approved update catalog entry or stable release. D-013 remains blocked.

### 0.3.15 — Integrated development test build (not released)

- Consolidated dashboard, diagnostics, portability, project intelligence, assisted profile discovery, backup-password remembrance and manual update-check improvements integrated into main.
- Development version only; planned 0.4.0 release remains blocked under D-013. Native updater follow-up, combined regression and owner PC acceptance remain outstanding. Historical test results apply only to their recorded candidates.

### 0.3.14 — Pending discovery visibility (AM-018)

- Show discovery candidates deferred by GitHub readiness checks, with the last observed status, reason and scan time.
- Keep pending candidates separate from tracked agents; no changes to eligibility, dispatch, continuation protocol or permissions.
- Local Node tests: 102 passed (96 existing, 6 added). Static dashboard markup and JavaScript syntax checks passed. The browser rendering test was blocked by the test environment; live Chrome acceptance remains pending.

### 0.3.13 — Transparent official logo

- Replaced the official artwork and extension icon with the transparent-background variant.
- No functional changes or additional permissions.

### 0.3.12 — Official branding

- Adopted the official AgentMason logo in the repository and Chrome extension.
- Replaced the previous dashboard and toolbar icon with the official artwork.
- No functional changes or additional permissions.

### 0.3.11 — Public source baseline

- Removed owner-specific default project configuration and anonymized examples and fixtures.
- New installations start without project profiles; existing locally stored data is preserved.
- Local tests cover profile preservation.
- No CI workflows.

### 0.3.10 — Rename to AgentMason

- Renamed AgentWatchdog to AgentMason in the extension and dashboard.
- Preserved registration, GitHub checks, the continuation protocol, permissions, storage keys and state handling.

### 0.3.9 — Automatic reactivation

- Added read-only monitoring of agents automatically stopped by GitHub.
- Restores monitoring when a package explicitly returns to a mapped ready state and its configured issue is open.
- Preserves counters, history and configuration; manual stops are respected.
- Previously observed signals are excluded from reuse. An ambiguous legacy signal may require a manual instruction.
- Waiting states, closed issues, unknown or unavailable status and duplicate agents do not trigger reactivation.
- No new permissions; tests use synthetic data.

### 0.3.8 — Automatic registration

- Added per-profile automatic registration and automatic start options, disabled by default.
- Discovers eligible open tabs through the existing alarm, including when the dashboard is closed.
- Defers automatic start until an explicit ready state is confirmed.
- Preserves manual stops and exclusions and avoids ambiguous or duplicate registrations.
- 76/76 Node tests passed (60 existing, 16 new); live Chrome/ChatGPT and live GitHub API integration were not tested in this version.

### 0.3.7 — Conversation titles

- Displays the Chrome tab title as the main label; package, role and project are secondary information.
- Keeps the last known title in a separate local cache, `watchdogDisplayTitles`.
- Retains original labels in historical events and preserves existing settings and counters.

### 0.3.6 — Authoritative coordinator status

- Explicit mapped ready or stop states override dependency-derived status.
- Closed issues still take precedence over queue data.
- Dependency evaluation remains limited to waiting states; unknown states are not readiness.
- Existing continuation checks and configuration remain unchanged.

### 0.3.5 — Send verification

- Verifies an outgoing instruction using the new user turn and the identified preceding response.
- Added explicit manual confirmation for `SEND_UNCERTAIN`, to be used only after visually verifying the actual send.
- Confirmation records the user's confirmation time and does not send another instruction or automatically resume monitoring.
- Uncertain results are not retried automatically.

### 0.3.4 — Slovak send-button label

- Added support for the Slovak label `Odoslať`.
- Visible, enabled controls are required; existing reservations are preserved.
- Verified on local fixtures, not the live site.

### 0.3.3 — Alternative conversation structure

- Added support for an alternative explicitly labeled conversation structure.
- Retained support for the previous format and rejected mixed or ambiguous structures.
- Verification was limited to local fixtures.

### 0.3.2 — Message-wrapper visibility

- Improved recognition of visible text in explicitly marked wrappers with CSS `display: contents`.
- Added diagnostics for missing role metadata, missing visible turns, a final user turn and a missing user turn.
- Verified on local fixtures.

### 0.3.1 — Signal detection

- Improved recognition of the exact final signal line and stable message identity across supported layouts.
- Distinguishes missing message identity from a missing signal.
- Existing send checks remain unchanged.

### 0.3.0 — Signal-gated continuation

- Introduced opt-in signal-gated continuation while retaining manual mode.
- Added local signal reservations and verification of sends to avoid duplicate use.
- Migration from older releases pauses previously running agents once; resume only after configuring the protocol.
- Local results: 36/36 Node tests, 14/14 probe fixtures and 21/21 signal fixtures passed. Full live browser integration was not run.

### 0.2.0 — Project profiles and bulk registration

- Added project profiles, work-package matching and bulk registration of eligible open conversations.
- Used fictional queue structures in public examples.
- Monitoring was started manually; automatic sending was not implemented in this release.

### 0.1.1 — Monitoring MVP improvements

- Expanded composer detection to support additional editor structures.
- Ambiguous editors remain unknown.
- Added support for local configuration, history, counters, bulk controls, two languages and themes.
- Used a manual send-and-confirm workflow; no automatic sending.
- 14 local unit tests passed; the historical browser smoke test did not establish full integration.

## References

- [Chrome extension service-worker lifecycle](https://developer.chrome.com/docs/extensions/develop/concepts/service-workers/lifecycle)
- [GitHub REST API — repository contents](https://docs.github.com/en/rest/repos/contents)
- [GitHub fine-grained personal access token permissions](https://docs.github.com/en/rest/authentication/permissions-required-for-fine-grained-personal-access-tokens)
- [OpenAI EU Terms of Use](https://openai.com/policies/eu-terms-of-use/)
