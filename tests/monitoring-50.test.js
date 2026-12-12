import { test } from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';

// Synthetic worker integration: no browser, live conversations, network or sends.
// A send attempt is recorded as a test failure even if production catches the error.
test('50 fictional conversations: registration, polling cadence and state isolation', async () => {
  const original = { chrome: globalThis.chrome, fetch: globalThis.fetch, now: Date.now,
    crypto: Object.getOwnPropertyDescriptor(globalThis, 'crypto') };
  if (!globalThis.crypto) Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
  let now = 1_000_000;
  Date.now = () => now;
  const id = n => `EX-${String(n).padStart(3, '0')}`;
  const rows = Array.from({ length: 50 }, (_, i) => ({ id: id(i + 1), status: 'READY', issue: i + 1 }));
  const tabs = rows.map((row, i) => ({ id: i + 1, title: row.id,
    url: `https://chatgpt.com/g/g-p-fixture${i < 25 ? 'A' : 'B'}/c/fiction-${i + 1}`,
    status: 'complete', discarded: false }));
  const duplicate = { ...tabs[49], id: 51, url: tabs[49].url.replace('fiction-50', 'conflict-50') };
  const repeated = { ...tabs[0], id: 52 };
  tabs.push(duplicate, repeated);
  const closed = new Set();
  const probes = new Map();
  const observations = [], requests = [], unexpected = [];
  const handlers = {};
  const event = name => ({ addListener: fn => { handlers[name] = fn; } });
  const clone = value => structuredClone(value);
  const profile = (suffix, interval) => ({ id: `fixture-${suffix}`, name: `Fiction ${suffix}`,
    project: `g-p-fixture${suffix}`, pattern: '\\bEX-\\d{3}\\b', autoRegister: true, autoStart: false,
    defaults: { autoContinue: false, interval, delay: 0 }, github: { enabled: true,
      repo: 'fixture-owner/fixture-repo', path: 'queue.json', branch: 'main', collection: 'packages' } });
  let stored = { watchdog: { profiles: [profile('A', 30), profile('B', 60)], agents: [], history: [] } };
  // Use normalized profiles exactly as the production settings handler does.
  const { profile: normalizeProfile } = await import('../profiles.js');
  stored.watchdog.profiles = stored.watchdog.profiles.map(normalizeProfile);
  let alarmCreated;
  const root = 'https://api.github.com/repos/fixture-owner/fixture-repo';
  globalThis.fetch = async (url, opts) => {
    requests.push(url);
    if (opts?.method !== 'GET' || opts?.headers?.Authorization) {
      unexpected.push('non-read-only or authenticated request'); throw Error('Fixture rejects request');
    }
    let body;
    if (url === `${root}/contents/queue.json?ref=main`) {
      body = { type: 'file', encoding: 'base64', content: Buffer.from(JSON.stringify({ packages: rows })).toString('base64') };
    } else {
      const issue = String(url).match(/^https:\/\/api\.github\.com\/repos\/fixture-owner\/fixture-repo\/issues\/([1-9]\d*)$/);
      if (!issue || Number(issue[1]) > 50) {
        unexpected.push(`unexpected endpoint ${url}`); throw Error('Fixture rejects endpoint');
      }
      body = { state: closed.has(Number(issue[1])) ? 'closed' : 'open', labels: [] };
    }
    return { ok: true, json: async () => clone(body) };
  };
  globalThis.chrome = {
    storage: { local: { get: async key => ({ [key]: clone(stored[key]) }),
      set: async value => { stored = { ...stored, ...clone(value) }; } } },
    tabs: { query: async () => clone(tabs) },
    scripting: { executeScript: async request => {
      if (request.args?.[0]?.action || request.args?.[0]?.signal !== false) {
        unexpected.push('unexpected browser action or signal-mode probe'); throw Error('Observation only');
      }
      observations.push(request.target.tabId);
      return [{ result: clone(probes.get(request.target.tabId) || { kind: 'idle', count: 2 }) }];
    } },
    alarms: { get: async () => alarmCreated, create: async (name, options) => { alarmCreated = { name, ...options }; }, onAlarm: event('alarm') },
    runtime: { id: 'fixture-extension', getURL: path => `chrome-extension://fixture-extension/${path}`,
      onMessage: event('message'), onInstalled: event('installed'), onStartup: event('startup') },
    action: { onClicked: event('action') },
    notifications: { onClicked: event('notification'), create: async () => 'fixture-notification' }
  };
  const send = async message => new Promise((resolve, reject) => {
    const accepted = handlers.message(message, { id: 'fixture-extension', url: 'chrome-extension://fixture-extension/dashboard.html' }, result => {
      if (result.ok) resolve(result.data); else reject(Error(result.error));
    });
    if (!accepted) reject(Error('Fixture message was rejected'));
  });
  const list = () => send({ type: 'list' });
  const tick = async () => { handlers.alarm({ name: 'watchdog-tick' }); return list(); };
  const reset = () => { requests.length = 0; observations.length = 0; };
  const checkRequests = numbers => {
    assert.equal(requests.length, numbers.length + 1, 'one shared queue fetch per check plus one per issue');
    assert.equal(new Set(requests).size, requests.length, 'no duplicate endpoint reads within a check');
    assert.deepEqual([...requests].sort(), [`${root}/contents/queue.json?ref=main`, ...numbers.map(n => `${root}/issues/${n}`)].sort());
  };
  const range = (first, last) => Array.from({ length: last - first + 1 }, (_, i) => first + i);
  const byPackage = s => new Map(s.agents.map(a => [a.config.packageId, a]));
  const stateOf = (s, n) => byPackage(s).get(id(n)).state;
  try {
    await import('../worker.js');
    let s = await tick();
    assert.deepEqual(alarmCreated, { name: 'watchdog-tick', periodInMinutes: 0.5 });
    assert.equal(s.agents.length, 49, 'both distinct conversations for EX-050 must be excluded');
    assert.equal(byPackage(s).has(id(50)), false);
    assert.equal(new Set(s.agents.map(a => a.key)).size, 49, 'duplicate tab does not create another agent');
    assert.equal(observations.length, 0, 'registration alone does not start monitoring');
    assert.ok(s.agents.every(a => a.mode === 'stopped' && !a.config.autoContinue));
    checkRequests(range(1, 49));
    const originalIds = new Map(s.agents.map(a => [a.key, a.id]));
    tabs.splice(tabs.indexOf(duplicate), 1);
    reset(); s = await tick();
    assert.equal(s.agents.length, 50);
    assert.equal(new Set(s.agents.map(a => a.key)).size, 50);
    assert.equal(byPackage(s).size, 50);
    checkRequests([50]);
    assert.ok(s.agents.filter(a => originalIds.has(a.key)).every(a => a.id === originalIds.get(a.key)));
    reset(); s = await tick();
    assert.equal(s.agents.length, 50);
    assert.equal(requests.length, 0);
    assert.equal(observations.length, 0);
    assert.equal(s.history.filter(e => e.event === 'AUTO_REGISTERED').length, 50);
    const identities = new Map(s.agents.map(a => [a.config.packageId, a.id]));
    await send({ type: 'all', action: 'start' });
    reset(); await send({ type: 'check' }); s = await list();
    checkRequests(range(1, 50));
    assert.deepEqual([...observations].sort((a,b) => a-b), range(1, 50));
    assert.ok(s.agents.every(a => a.state === 'READY' && a.reason === 'REVIEW_REQUIRED' && a.lastCheck === now));
    const stableHistoryLength = s.history.length;
    now += 29_000; reset(); s = await tick();
    assert.equal(requests.length, 0); assert.equal(observations.length, 0);
    assert.equal(s.history.length, stableHistoryLength);
    now += 1_000; reset(); s = await tick();
    checkRequests(range(1, 25));
    assert.deepEqual([...observations].sort((a,b) => a-b), range(1, 25));
    assert.ok(s.agents.every(a => a.lastCheck === (Number(a.config.packageId.slice(3)) <= 25 ? now : now - 30_000)));
    assert.equal(s.history.length, stableHistoryLength, 'unchanged observations must not create transition history');
    now += 30_000;
    rows[0].status = 'WAITING'; rows[1].status = 'DONE'; closed.add(3);
    probes.set(4, { kind: 'busy' }); tabs.find(t => t.id === 5).discarded = true;
    probes.set(6, { kind: 'blocked', reason: 'UI_ALERT' });
    rows[25].status = 'WAITING'; rows[26].status = 'UNRECOGNIZED';
    reset(); s = await tick(); checkRequests(range(1, 50));
    assert.deepEqual([...observations].sort((a,b) => a-b), range(1, 50).filter(n => n !== 5));
    const expected = new Map([[1,'WAITING'],[2,'STOPPED'],[3,'STOPPED'],[4,'GENERATING'],[5,'MISSING'],[6,'PAUSED'],[26,'WAITING'],[27,'WAITING']]);
    for (const n of range(1, 50)) assert.equal(stateOf(s,n), expected.get(n) || 'READY', id(n));
    assert.equal(byPackage(s).get(id(3)).reason, 'ISSUE_CLOSED');
    assert.equal(byPackage(s).get(id(27)).reason, 'GH_UNKNOWN');
    assert.equal(s.history.length, stableHistoryLength + expected.size);
    assert.ok(s.agents.every(a => a.id === identities.get(a.config.packageId) && a.cycles === 0 && !a.dispatch && !a.pending));
    assert.equal(s.agents.length, 50);
    // Queue two forced checks concurrently: the worker must serialize both, and
    // neither one may duplicate agents, lose local state, or create false transitions.
    reset(); await Promise.all([send({ type: 'check' }), send({ type: 'check' })]); s = await list();
    assert.equal(s.agents.length, 50);
    assert.equal(s.history.length, stableHistoryLength + expected.size);
    assert.ok(s.agents.every(a => a.id === identities.get(a.config.packageId) && a.cycles === 0));
    assert.deepEqual(unexpected, []);
  } finally {
    Date.now = original.now;
    globalThis.fetch = original.fetch;
    if (original.chrome === undefined) delete globalThis.chrome; else globalThis.chrome = original.chrome;
    if (original.crypto) Object.defineProperty(globalThis, 'crypto', original.crypto); else delete globalThis.crypto;
  }
});
