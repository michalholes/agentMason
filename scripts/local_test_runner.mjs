#!/usr/bin/env node
// Local deterministic offline test runner (AM-035).
// Runs existing project tests as isolated subprocess commands and reports
// honest per-command PASS/FAIL/NOT RUN with a meaningful process exit status.
// No CI, no network, no product runtime changes. See
// coordination/am-035-test-runner-guide.md for exact usage.

import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const manifestPath = path.join(root, 'scripts', 'local-test-groups.json');

const USAGE = `Usage: node scripts/local_test_runner.mjs [options]

Options:
  --list                     List groups, commands and prerequisites, then exit.
  --groups a,b               Run only these groups (default: node,browser,browser-display,native).
  --only name[,name...]      Run only commands matching these names (substring or exact file name).
  --skip name[,name...]      Skip commands matching these names.
  --timeout SECONDS          Per-command timeout (default 600).
  --verbose                  Stream every command's output live.
  --report FILE              Write a machine-readable JSON report to FILE.
  -h, --help                 Show this help.

Exit status: 0 all selected commands PASS, 1 at least one FAIL,
2 no FAIL but some selected commands NOT RUN (missing prerequisite or interrupted).`;

const parseArgs = (argv) => {
  const args = { groups: null, only: null, skip: null, timeout: 600, verbose: false, report: null, list: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--list') args.list = true;
    else if (a === '-h' || a === '--help') args.help = true;
    else if (a === '--verbose') args.verbose = true;
    else if (a === '--groups' || a === '--only' || a === '--skip') args[a.slice(2)] = argv[++i] ?? '';
    else if (a === '--timeout') args.timeout = Number(argv[++i]);
    else if (a === '--report') args.report = argv[++i];
    else throw new Error(`Unknown option: ${a}`);
  }
  if (!Number.isFinite(args.timeout) || args.timeout <= 0) throw new Error('--timeout must be a positive number');
  const split = (v) => (v ? v.split(',').map((s) => s.trim()).filter(Boolean) : null);
  return { ...args, groups: split(args.groups), only: split(args.only), skip: split(args.skip) };
};

// --- Prerequisite detection (cached, each returns {ok, reason}) -------------
const chromiumPath = '/usr/bin/chromium';
const prerequisites = {
  node: () => ({ ok: true, reason: '' }),
  browser: () => {
    if (!existsSync(chromiumPath)) return { ok: false, reason: `${chromiumPath} not found` };
    try {
      const r = spawnSyncStatus('python3', ['-c', 'import playwright']);
      if (r !== 0) return { ok: false, reason: 'python3 cannot import the playwright package (install with: pip install playwright)' };
    } catch {
      return { ok: false, reason: 'python3 not available' };
    }
    return { ok: true, reason: '' };
  },
  display: () => (process.env.DISPLAY || process.env.WAYLAND_DISPLAY
    ? { ok: true, reason: '' }
    : { ok: false, reason: 'no DISPLAY/WAYLAND_DISPLAY environment (headful Chromium tests need a display)' }),
  mono: () => {
    try {
      const r = spawnSyncStatus('mono', ['--version']);
      if (r !== 0) return { ok: false, reason: 'mono runtime not available on PATH' };
    } catch {
      return { ok: false, reason: 'mono runtime not available on PATH' };
    }
    return { ok: true, reason: '' };
  },
};

function spawnSyncStatus(cmd, args) {
  const r = spawnSync(cmd, args, { stdio: 'ignore' });
  return r.status ?? 1;
}

// --- Group/manifest expansion ----------------------------------------------
const buildCommand = (name, file) => (file.endsWith('.test.js')
  ? { name, cmd: ['node', '--test', file] }
  : { name, cmd: ['python3', file] });

const expandManifest = (manifest) => {
  const groups = {};
  for (const [group, def] of Object.entries(manifest.groups)) {
    let entries = [];
    if (def.pattern) {
      const prefix = def.pattern.slice(0, def.pattern.indexOf('*'));
      entries = entries.concat(listDirSorted(path.join(root, prefix))
        .map((f) => `${prefix}${f}`)
        .filter((f) => matchesPattern(f, def.pattern)));
    }
    entries = entries.concat(def.files ?? []);
    const exclude = new Set(def.exclude ?? []);
    const commands = [];
    for (const file of entries) {
      if (exclude.has(file)) continue;
      if (!existsSync(path.join(root, file))) throw new Error(`Manifest references missing file: ${file}`);
      commands.push(buildCommand(file, file));
    }
    for (const c of def.commands ?? []) {
      if (!Array.isArray(c.cmd) || c.cmd.some((x) => typeof x !== 'string')) throw new Error(`Invalid command in group ${group}`);
      commands.push({ name: c.name, cmd: c.cmd });
    }
    if (!commands.length) throw new Error(`Group ${group} expanded to zero commands`);
    commands.sort((a, b) => a.name.localeCompare(b.name));
    groups[group] = { prerequisite: def.prerequisite, commands };
  }
  return groups;
};

const matchesPattern = (file, pattern) => {
  const re = new RegExp(`^${pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^.]*')}$`);
  return re.test(file);
};

function listDirSorted(dir) {
  if (!existsSync(dir) || !statSync(dir).isDirectory()) return [];
  return readdirSync(dir).sort();
}

// --- Execution --------------------------------------------------------------
const selectCommands = (groups, selected, only, skip) => {
  const plan = [];
  const unknownGroup = (g) => !groups[g] && g !== 'selftest';
  for (const g of selected) {
    const group = groups[g];
    if (!group) throw new Error(`Unknown group: ${g}`);
    const prereq = group.prerequisite ? prerequisites[group.prerequisite]() : { ok: true, reason: '' };
    for (const c of group.commands) {
      const name = `${g}/${c.name}`;
      if (only && !only.some((o) => c.name === o || c.name.includes(o) || name.includes(o))) continue;
      if (skip && skip.some((s) => c.name === s || c.name.includes(s) || name.includes(s))) continue;
      plan.push({ group: g, name: c.name, fullName: name, cmd: c.cmd, prereqOk: prereq.ok, prereqReason: prereq.reason });
    }
  }
  return plan;
};

const runCommand = (entry, timeoutMs, verbose) => new Promise((resolve) => {
  const started = Date.now();
  const child = spawn(entry.cmd[0], entry.cmd.slice(1), {
    cwd: root,
    env: process.env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  let failed = false;
  const collect = (chunk) => {
    const text = chunk.toString();
    out += text;
    if (out.length > 200000) out = `...[truncated]...\n${out.slice(-200000)}`;
    if (verbose) process.stdout.write(text);
  };
  child.stdout.on('data', collect);
  child.stderr.on('data', collect);
  const timer = setTimeout(() => {
    failed = true;
    try { child.kill('SIGKILL'); } catch {}
  }, timeoutMs);
  const onInterrupt = () => { try { child.kill('SIGTERM'); } catch {} };
  process.on('SIGINT', onInterrupt);
  process.on('SIGTERM', onInterrupt);
  const finish = (status, extra = {}) => {
    clearTimeout(timer);
    process.off('SIGINT', onInterrupt);
    process.off('SIGTERM', onInterrupt);
    resolve({ ...entry, status, durationMs: Date.now() - started, output: out, interrupted: interrupted, ...extra });
  };
  child.on('error', (err) => finish('FAIL', { exitCode: null, error: String(err) }));
  child.on('close', (code, signal) => {
    if (signal && interrupted) return finish('NOT RUN', { exitCode: null, reason: 'interrupted before completion' });
    if (signal === 'SIGKILL' && failed) return finish('FAIL', { exitCode: null, reason: `timed out after ${timeoutMs} ms` });
    finish(code === 0 ? 'PASS' : 'FAIL', { exitCode: code });
  });
});

let interrupted = false;
const onGlobalInterrupt = () => { interrupted = true; };
process.on('SIGINT', onGlobalInterrupt);
process.on('SIGTERM', onGlobalInterrupt);

const printResult = (r) => {
  const detail = r.status === 'NOT RUN' && r.reason ? ` (${r.reason})` : '';
  console.log(`[${r.status}] ${r.fullName} (${r.durationMs} ms${r.exitCode !== undefined && r.exitCode !== null ? `, exit ${r.exitCode}` : ''})${detail}`);
};

const summarize = (results) => {
  const count = (s) => results.filter((r) => r.status === s).length;
  return { pass: count('PASS'), fail: count('FAIL'), notRun: count('NOT RUN'), total: results.length };
};

// --- Main -------------------------------------------------------------------
const main = async () => {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.error(String(e.message ?? e));
    console.error(USAGE);
    process.exit(2);
  }
  if (args.help) { console.log(USAGE); process.exit(0); }

  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  let groups;
  try {
    groups = expandManifest(manifest);
  } catch (e) {
    console.error(`Manifest error: ${e.message}`);
    process.exit(2);
  }

  const selected = args.groups ?? ['node', 'browser', 'browser-display', 'native'];
  let plan;
  try {
    plan = selectCommands(groups, selected, args.only, args.skip);
  } catch (e) {
    console.error(String(e.message ?? e));
    console.error(`Available groups: ${Object.keys(groups).join(', ')}`);
    process.exit(2);
  }

  console.log(`Local test runner — ${plan.length} selected command(s) in groups: ${selected.join(', ')}`);
  if (args.list) {
    for (const entry of plan) {
      const tag = entry.prereqOk ? 'ready' : `prerequisite missing: ${entry.prereqReason}`;
      console.log(`  ${entry.fullName} :: ${entry.cmd.join(' ')} [${tag}]`);
    }
    process.exit(0);
  }
  if (!plan.length) { console.error('No commands selected.'); process.exit(2); }

  const results = [];
  for (const entry of plan) {
    if (interrupted) {
      results.push({ ...entry, status: 'NOT RUN', durationMs: 0, output: '', reason: 'not started (run interrupted)' });
      continue;
    }
    if (!entry.prereqOk) {
      const r = { ...entry, status: 'NOT RUN', durationMs: 0, output: '', exitCode: null, reason: `prerequisite missing: ${entry.prereqReason}` };
      printResult(r);
      results.push(r);
      continue;
    }
    console.log(`RUN ${entry.fullName} :: ${entry.cmd.join(' ')}`);
    const r = await runCommand(entry, args.timeout * 1000, args.verbose);
    printResult(r);
    if (r.status === 'FAIL' && !args.verbose) {
      const tail = r.output.trim().split('\n').slice(-40).join('\n');
      if (tail) console.log(`---- output tail: ${entry.fullName} ----\n${tail}\n----`);
    }
    results.push(r);
    if (interrupted) console.log('Interrupted; marking remaining commands NOT RUN.');
  }

  const summary = summarize(results);
  console.log(`\nSummary: ${summary.pass} PASS, ${summary.fail} FAIL, ${summary.notRun} NOT RUN, ${summary.total} total.`);
  for (const r of results.filter((x) => x.status === 'NOT RUN')) {
    console.log(`  NOT RUN: ${r.fullName} — ${r.reason ?? 'unknown reason'}`);
  }

  if (args.report) {
    const report = {
      startedAt: new Date().toISOString(),
      cwd: root,
      results: results.map(({ output, ...rest }) => ({ ...rest, outputBytes: output.length })),
      summary,
    };
    writeFileSync(args.report, `${JSON.stringify(report, null, 2)}\n`);
    console.log(`JSON report written to ${args.report}`);
  }

  if (summary.fail > 0) process.exit(1);
  if (summary.notRun > 0) process.exit(2);
  process.exit(0);
};

await main();
