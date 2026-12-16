# AM-035 — Local deterministic test runner guide

A07 package AM-035 (issue #63). This guide documents the optional local runner at
`scripts/local_test_runner.mjs`. The runner executes the repository's **existing**
Node and synthetic Chromium tests as isolated subprocess commands and reports honest
per-command results. It is a local developer tool only: no CI, no network access, no
product runtime, dashboard or monitoring changes.

## What it runs

Groups are defined in `scripts/local-test-groups.json` and expand deterministically
(sorted file lists):

| Group | Content | Command form | Prerequisite |
|---|---|---|---|
| `node` | every `tests/*.test.js` | `node --test <file>` | node |
| `browser` | headless Chromium DOM tests (`tests/*.py`, excluding the display/mono group files) | `python3 <file>` | python3 with the `playwright` package, `/usr/bin/chromium` |
| `browser-display` | `browser_smoke.py`, `cloud_storage_restart.py`, `native_update_binding.py`, `unpacked_update_lifecycle.py` (headful Chromium) | `python3 <file>` | browser prerequisites **plus** a display (`DISPLAY`/`WAYLAND_DISPLAY`) |
| `native` | `native_setup_framework.py` (PE framework build test) | `python3 <file>` | `mono` on PATH |
| `selftest` | two trivial inline commands used to verify PASS/FAIL/exit reporting | `node -e ...` | node |

Default selection: `node,browser,browser-display,native`. The `selftest` group exists
only for explicit selection.

## Commands

```bash
node scripts/local_test_runner.mjs                       # default groups
node scripts/local_test_runner.mjs --groups node         # only the Node group
node scripts/local_test_runner.mjs --groups browser --only dashboard_display
node scripts/local_test_runner.mjs --skip browser_smoke --groups browser,browser-display
node scripts/local_test_runner.mjs --list                # show plan, run nothing
node scripts/local_test_runner.mjs --report results.json --verbose
```

Options: `--groups a,b`, `--only name[,...]`, `--skip name[,...]`, `--timeout SECONDS`
(default 600 per command), `--verbose` (stream all output), `--report FILE`
(machine-readable JSON), `--list`, `--help`. Name matching for `--only`/`--skip` is
substring or exact-name match against the command name and its `group/name` form.

## Prerequisites

- Node >= 18 (tested with v20.19.2).
- Python 3 with the `playwright` package importable by `python3`, and `/usr/bin/chromium`.
  A per-user virtualenv is sufficient; run the runner with that venv first on `PATH`, e.g.
  `PATH=/path/to/venv/bin:$PATH node scripts/local_test_runner.mjs --groups browser`.
  No Playwright browser download is needed: tests launch `/usr/bin/chromium` directly.
- A display (X11 or Wayland) for the `browser-display` group; those tests launch Chromium
  headful on purpose.
- `mono` only for the `native` group.

## Honest result semantics

- Every selected command is reported as `PASS`, `FAIL` or `NOT RUN` with its duration and
  process exit code. A command whose prerequisite is missing is `NOT RUN` with the concrete
  reason; it is **never** reported as passed.
- Failed commands print the last 40 lines of output (all output with `--verbose`).
- Process exit status:
  - `0` — every selected command PASS.
  - `1` — at least one FAIL (including timeout or spawn error).
  - `2` — no FAIL, but at least one selected command NOT RUN (missing prerequisite or an
    interrupted run), or a usage/selection error.
- The runner never modifies test files or assertions and never retries a failed command.
- Interruption: `Ctrl+C` (`SIGINT`) or `SIGTERM` terminates the running child, marks all
  commands that did not complete as `NOT RUN (interrupted)`, prints the partial summary and
  exits with status `2`. Partial output collected so far stays visible.

## Offline synthetic vs live acceptance

Everything this runner executes is **offline synthetic testing**: Node unit tests and
Chromium tests that load the extension locally against mocked or intercepted pages with
fictional data. No test launched by this runner contacts live ChatGPT, GitHub accounts or
cloud services in a way that constitutes product acceptance. A green run here is evidence
of synthetic correctness only; **live/owner acceptance is a separate process** recorded in
the coordination queue and is never claimed by this tool or its reports.

## Known limitations

- Sequential execution by design (deterministic ordering, no resource contention);
  large runs take several minutes.
- `browser-display` tests require a real display and will FAIL (not silently pass) in
  headless environments; use `--groups browser` or `--skip` accordingly.
- The JSON report omits full output (records sizes only) to keep reports small.
- The runner reflects the manifest at run time; adding a new test file is picked up
  automatically for `node`/`browser` patterns, but special prerequisites are defined
  statically in `scripts/local-test-groups.json`.

## Evidence

Implementation and test evidence for AM-035 is recorded in issue #63 (exact SHA, changed
files, actual results). The `selftest` group intentionally includes a failing command to
prove FAIL reporting and exit status propagation; it is never part of the default groups.
