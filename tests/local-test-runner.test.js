import test from 'node:test';import assert from 'node:assert/strict';import {spawnSync} from 'node:child_process';import {existsSync,readFileSync} from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const runner=path.join(root,'scripts','local_test_runner.mjs');
const run=(args,env={})=>spawnSync('node',[runner,...args],{cwd:root,encoding:'utf8',timeout:120000,env:{...process.env,...env}});
const manifest=JSON.parse(readFileSync(path.join(root,'scripts','local-test-groups.json'),'utf8'));

test('group manifest stays offline and references only existing files',()=>{
  for(const [group,def] of Object.entries(manifest.groups)){
    assert.ok(def.prerequisite,'group declares a prerequisite: '+group);
    for(const file of [...(def.files??[]),...(def.exclude??[])]){
      assert.ok(existsSync(path.join(root,file)),'manifest file exists: '+file);
    }
  }
  const raw=JSON.stringify(manifest);
  assert.ok(!/https?:\/\//.test(raw),'manifest contains no URLs or live endpoints');
});

test('--list expands every group without running anything',()=>{
  const r=run(['--list','--groups','selftest,node']);
  assert.equal(r.status,0,r.stderr);
  assert.match(r.stdout,/selftest\/selftest-pass :: node -e process\.exit\(0\)/);
  assert.match(r.stdout,/node\/tests\/core\.test\.js :: node --test tests\/core\.test\.js \[ready\]/);
  assert.ok(!r.stdout.includes('[PASS]'),'list must not execute tests');
});

test('selftest group reports honest PASS/FAIL and exit 1',()=>{
  const r=run(['--groups','selftest']);
  assert.equal(r.status,1);
  assert.match(r.stdout,/\[PASS\] selftest\/selftest-pass \(\d+ ms, exit 0\)/);
  assert.match(r.stdout,/\[FAIL\] selftest\/selftest-fail \(\d+ ms, exit 3\)/);
  assert.match(r.stdout,/Summary: 1 PASS, 1 FAIL, 0 NOT RUN/);
});

test('empty selection is reported as exit 2, never as success',()=>{
  const r=run(['--groups','selftest','--skip','selftest-pass,selftest-fail']);
  assert.equal(r.status,2);
  assert.match(r.stderr,/No commands selected\./);
});

test('unknown group and empty selection fail fast with exit 2',()=>{
  const bad=run(['--groups','no-such-group']);
  assert.equal(bad.status,2);
  assert.match(bad.stderr,/Unknown group/);
  const empty=run(['--groups','selftest','--only','never-matches']);
  assert.equal(empty.status,2);
  assert.match(empty.stderr,/No commands selected\./);
});
