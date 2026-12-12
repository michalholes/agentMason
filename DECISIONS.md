# Project decisions

Recorded from the owner-approved project instructions and existing repository documentation, 2026-12-11.

- **D-001:** AgentMason is a standalone local Chrome Manifest V3 product. Existing architecture, local profiles, data, and update-in-place compatibility remain intact.
- **D-002:** Extension GitHub integration is read-only. Authorized development agents may maintain this repository. GitHub is the authoritative coordination record.
- **D-003:** Preserve the existing continuation protocol and platform rules. No bypasses, new permissions, unapproved product limits, telemetry, or mandatory paid services.
- **D-004:** Local testing only; no GitHub Actions or hosted CI. A02 independently verifies exact candidates; synthetic results are not live acceptance.
- **D-005:** Preserve English/Slovak, light/dark/system themes and official transparent branding. Use fictional public examples; do not publish secrets or user data.
- **D-006:** A06 owns the queue, integration and releases. Keep release versions consistent and tie distributions to verified exact commits.

Roadmap targets remain proposals, not release commitments. Future architecture or policy changes require owner approval.

- **D-007 (2026-12-12):** Owner requested a combined local/cloud portability target in 0.4.0. AM-019 is a linked requirement of AM-008. This planning decision does not approve any new extension permissions or specific sensitive-data handling architecture; those require a separate owner decision before implementation. Existing local/offline mode remains available.

- **D-008:** Owner-approved architecture (D-008, 2026-12-12): optional Google Drive app-specific storage (appDataFolder, drive.appdata scope); one developer-managed Google Cloud/OAuth registration for official distribution, explicit user account selection and consent, no user-managed GCP project. Client-side AES-256-GCM encrypted configuration with a separate user-held recovery password. Automatic synchronization after settings changes and a manual sync option; merge independent changes and ask the user to resolve conflicts. Profiles and preferences sync; user's own read-only GitHub token, conversation inventory, history and statistics are individually optional; active monitoring state and ChatGPT login sessions excluded. Local credential-free export and offline mode retained. Only minimal permissions necessary for this approved feature are authorized in principle. Validate exact Chrome identity/permission and OAuth requirements, stable extension ID and existing-installation migration, costs and distribution prerequisites before live release; no unrelated permissions, required paid services, or real secrets in fixtures. No claim that OAuth registration or live service is available yet.

- **D-009 (2026-12-12):** Owner approved GNU GPL v3 licensing for AgentMason software with separate branding guidance. Implementation uses SPDX `GPL-3.0-only` (not an automatic grant for future GPL versions). Preserve applicable third-party notices; verify rights and distribution obligations before release. Branding must not restrict GPL software rights or imply trademark registration. See LICENSE and BRANDING.md.

- **D-010 (2026-12-12):** Owner approved password-encrypted local export and import for AM-008 in 0.4.0, with optional inclusion of the user's own GitHub token. The minimum password length when creating an encrypted local backup is 8 characters. Retain the standard credential-free export. Reuse the authenticated encryption design approved for cloud portability (D-008). Detect the format at import and request the password for encrypted backups; validate and preview before applying. Exclude session data and conversation contents. No unrelated permissions, live account access or changes to the continuation protocol are authorized by this decision.

- **D-008 clarification (2026-12-12):** Manual encrypted backup export to and import from the user's Google Drive app-specific storage must work independently of automatic synchronization; explicit user actions, preview before restore, and no silent replacement of existing configuration. Existing Google Drive authorization/storage scope remains unchanged.
