# AgentMason roadmap

The following release targets are proposed planning groups, not delivery commitments. GitHub issues track individual requirements and acceptance criteria. GitHub Actions/CI remains disabled; verification is performed locally and live checks are supervised.

## Execution packages

Owner-approved consolidation on 2026-12-12: existing issues remain the requirements register; only the eight original execution leads (plus AM-020, approved subsequently) in QUEUE.json receive separate claims and handoffs. Three first-wave packages (AM-001, AM-016, AM-018) retain their existing scope. Remaining requirements are grouped as follows:

| Lead | Delivery package | Original requirements | Target |
| --- | --- | --- | --- |
| [AM-008](../../issues/8) | Portability and configuration | AM-008, AM-011, AM-013, AM-019 | 0.4.0 |
| [AM-003](../../issues/3) | Reliability and controls | AM-003, AM-004, AM-005 | 0.4.0 |
| [AM-002](../../issues/2) | Dashboard and UX | AM-002, AM-006, AM-010, AM-015 | 0.4.0 |
| [AM-020](../../issues/23) | Optional Raspberry Pi remote agent management | AM-020 | 0.4.0 |
| [AM-017](../../issues/17) | Independent release QA | AM-017 and integrated regression acceptance | 0.4.0 |
| [AM-007](../../issues/7) | Project Intelligence | AM-007, AM-009, AM-012, AM-014 | 0.4.0 |

Portability is prioritized. AM-020 proceeds in parallel in the new server/ subtree; its acceptance is included in AM-017. Shared UI/state ownership is sequenced to avoid conflicting edits; A06 may revise dependencies where genuinely disjoint ownership is verified.

## 0.4.0 — Dashboard, Reliability, Portability, Project Intelligence & Remote Management

**Release gate (D-013): BLOCKED** pending independent live acceptance of the requested Raspberry Pi continuation capability under D-012. Telegram status reception and synthetic checks alone are insufficient. Development and QA may continue.

Owner priority: deliver the consolidated AM-008 portability package early, after AM-001 integration. The release acceptance scope includes AM-008, AM-011, AM-013 and AM-019. Cloud portability is an opt-in feature of the 0.4.0 target; architecture approved in D-008. Technical OAuth, distribution, existing-installation migration and live verification remain outstanding.

| Issue | Feature | Priority |
| --- | --- | --- |
| [AM-001](../../issues/1) | Group conversations by project | High |
| [AM-008](../../issues/8) | Standard and optional password-encrypted configuration export/import (D-010) | High |
| [AM-011](../../issues/11) | Graphical project-profile editor and assisted prefix setup (D-011) | High |
| [AM-013](../../issues/13) | Version availability notification | Medium |
| [AM-019](../../issues/22) | Optional encrypted Google Drive cloud portability (architecture approved) | High |
| [AM-002](../../issues/2) | Search, filters and sorting | High |
| [AM-003](../../issues/3) | Inactivity and tab-health diagnostics | High |
| [AM-004](../../issues/4) | GitHub availability and rate-limit diagnostics | High |
| [AM-005](../../issues/5) | Global automation-off control | High |
| [AM-006](../../issues/6) | Attention count on extension badge | High |
| [AM-010](../../issues/10) | Archive completed conversations | Medium |
| [AM-015](../../issues/15) | Optional sound notifications | Low |
| [AM-016](../../issues/16) | Local 50-agent simulation | High |
| [AM-020](../../issues/23) | Optional Raspberry Pi service and Telegram remote management (D-012; parallel) | High |
| [AM-017](../../issues/17) | Supervised live monitoring acceptance | High |
| [AM-018](../../issues/18) | Visibility of discovered conversations awaiting GitHub readiness (implemented early in 0.3.14; live acceptance pending) | High |

| [AM-007](../../issues/7) | GitHub issue and pull request links | High |
| [AM-009](../../issues/9) | Work-cycle statistics | Medium |
| [AM-012](../../issues/12) | Read-only project overview | High |
| [AM-014](../../issues/14) | Event history CSV export | Medium |

| [AM-023](../../issues/33) | Assisted prefix, repository and queue schema discovery (D-015) | High |

| [AM-024](../../issues/35) | Local backup password remembrance and restore feedback (D-016) | High |
| [AM-025](../../issues/37) | User-initiated dashboard updates (D-017) | High |

| [AM-026](../../issues/41) | General conversation profile without GitHub (D-018) | High |

| [AM-027](../../issues/44) | Automatic monitoring recovery after temporary draft clearance and accurate pause diagnostics | High |

| [AM-028](../../issues/48) | Automatic archive and restore by tab availability | High |

| [AM-029](../../issues/50) | Compact status details with per-row information toggle | High |

## 0.5.0 — Reserved

Project Intelligence (AM-007/009/012/014) moved into 0.4.0 by owner approval; no separate features currently assigned.

## 0.6.0 — Reserved

No separate work package currently assigned; local and cloud portability targets consolidated into 0.4.0 by owner request.

## 0.7.0 — Server Edition (exploratory)

Evaluate further independent read-only project monitoring through documented APIs beyond the 0.4.0 AM-020 service. Platform compatibility and supported authentication require separate validation before implementation.

## 1.0.0 — Stable Release

Complete documentation, regression and acceptance testing, GPL-3.0-only license compliance (D-009) and public distribution review.

## Development principles

- GitHub remains the authoritative source of work-package status.
- GitHub integration remains read-only.
- Preserve local settings and existing user controls.
- No changes to the continuation protocol or extension permissions without a separate decision.
- Distinguish simulated, supervised live and unverified test results.
- Keep repository documentation, issues and commit messages in English.
