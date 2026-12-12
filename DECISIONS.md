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
