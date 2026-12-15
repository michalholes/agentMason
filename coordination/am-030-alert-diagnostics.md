# AM-030 — UI_ALERT observation evidence

## Findings

The 0.3.22 probe treats every visible element matching its blocking selector
union as UI_ALERT. That includes all visible `role="alert"` elements, not
just modal dialogs and explicit approval controls. The isolated fixture
"informational fixture mislabelled as alert" demonstrates a false positive
relative to the fixture's known purpose. An actual warning can have exactly
the same structural semantics. Even a polite live-region attribute on an
alert is insufficient evidence to distinguish the two. A correctly marked
`role="status"` or ordinary polite live region does not trigger the original
blocking selector.

The owner's screenshot establishes a UI_ALERT pause, not the matched DOM
element or the purpose of that element. No live ChatGPT account was accessed.
The owner-specific cause remains unverified. No blocking selector is removed
or weakened on the basis of the fixture. The remaining production correction
requires positive evidence of an established nonblocking UI contract.

## Read-only diagnostics

A matching observation now records only one fixed category/reason pair,
prioritizing explicit dialog and approval evidence over a generic alert:

| Category | Blocking reason |
| --- | --- |
| blocking-dialog | alert-dialog |
| blocking-dialog | modal-dialog |
| approval-control | explicit-approval-control |
| alert | ambiguous-alert |
| unknown | unknown |

The worker stores the allowlisted pair and local check time in
`agent.diagnostics.alertObservation` for normal monitoring and draft
observations, and for a dispatch result returning UI_ALERT. An unavailable
subsequent observation preserves the previous timestamped evidence; a
successful non-alert monitoring observation replaces it. Existing UI_ALERT
pauses are not polled or automatically resumed. Diagnostics do not change
eligibility, warnings, approval, pause/stop or archive behavior. No transcript,
element text, attribute values, DOM identifiers or conversation identifiers
are added to alert diagnostics. No new permission, endpoint or telemetry.
Dashboard presentation belongs to AM-029/A06, not this package.

## Minimal owner-side observation if the issue recurs

After loading a reviewed test build, if a new UI_ALERT pause occurs, leave
the alert unresolved. In the extension service worker's DevTools console,
the following read-only expression prints only the new diagnostic records,
without conversation identifiers or content:

```js
chrome.storage.local.get('watchdog').then(({watchdog}) =>
  console.table((watchdog?.agents ?? [])
    .filter(a => a.reason === 'UI_ALERT')
    .map(a => a.diagnostics?.alertObservation ??
      {category:'unknown', blockingReason:'unknown'})))
```

Report the corresponding category/reason and whether the visible UI is
actually blocking, informational, or unclear (no private text or screenshot
required). If only an ambiguous alert is observed, a documented or
independently verified structural contract establishing that particular UI
as nonblocking is still required before considering any classification
change. Do not dismiss or approve warnings for this investigation.

## Verification scope

Synthetic Chromium fixtures compare informational status semantics,
mislabelled informational alerts, structurally indistinguishable warnings,
modal and approval controls, visibility and precedence. Node checks cover
allowlisting, persistence through normal and draft observations, and unchanged
pause/recovery outcomes. Independent exact-head review and owner-specific
observation remain outstanding. This is diagnostic work, not a claim that
the owner's original pause is fixed.
