# AgentMason roadmap

The following release targets are proposed planning groups, not delivery commitments. GitHub issues track individual requirements and acceptance criteria. GitHub Actions/CI remains disabled; verification is performed locally and live checks are supervised.

## 0.4.0 — Dashboard, Reliability & Configuration Portability

Owner priority: deliver AM-008 and AM-011 early, after AM-001 integration and before further dashboard enhancements. The release acceptance scope includes both.

| Issue | Feature | Priority |
| --- | --- | --- |
| [AM-001](../../issues/1) | Group conversations by project | High |
| [AM-008](../../issues/8) | Configuration export/import without credentials | High |
| [AM-011](../../issues/11) | Graphical project-profile editor | High |
| [AM-002](../../issues/2) | Search, filters and sorting | High |
| [AM-003](../../issues/3) | Inactivity and tab-health diagnostics | High |
| [AM-004](../../issues/4) | GitHub availability and rate-limit diagnostics | High |
| [AM-005](../../issues/5) | Global automation-off control | High |
| [AM-006](../../issues/6) | Attention count on extension badge | High |
| [AM-010](../../issues/10) | Archive completed conversations | Medium |
| [AM-015](../../issues/15) | Optional sound notifications | Low |
| [AM-016](../../issues/16) | Local 50-agent simulation | High |
| [AM-017](../../issues/17) | Supervised live monitoring acceptance | High |
| [AM-018](../../issues/18) | Visibility of discovered conversations awaiting GitHub readiness (implemented early in 0.3.14; live acceptance pending) | High |

## 0.5.0 — Project Intelligence

| Issue | Feature | Priority |
| --- | --- | --- |
| [AM-007](../../issues/7) | GitHub issue and pull request links | High |
| [AM-009](../../issues/9) | Work-cycle statistics | Medium |
| [AM-012](../../issues/12) | Read-only project overview | High |
| [AM-014](../../issues/14) | Event history CSV export | Medium |

## 0.6.0 — Version Management

| Issue | Feature | Priority |
| --- | --- | --- |
| [AM-013](../../issues/13) | Version availability notification | Medium |

## 0.7.0 — Server Edition (exploratory)

Evaluate independent read-only project monitoring through documented APIs. Platform compatibility and supported authentication require separate validation before implementation.

## 1.0.0 — Stable Release

Complete documentation, regression and acceptance testing, licensing decision and public distribution review.

## Development principles

- GitHub remains the authoritative source of work-package status.
- GitHub integration remains read-only.
- Preserve local settings and existing user controls.
- No changes to the continuation protocol or extension permissions without a separate decision.
- Distinguish simulated, supervised live and unverified test results.
- Keep repository documentation, issues and commit messages in English.
