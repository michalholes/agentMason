import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createBrowserAdapter} from './browser.mjs';

async function helper(t,makeBody){
  const dir=await mkdtemp(join(tmpdir(),'am-020-browser-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const path=join(dir,'helper.sh');
  await writeFile(path,`#!/bin/sh\n${makeBody(dir)}\n`,{mode:0o700});
  return {dir,path};
}

test('browser adapter stays unavailable without an explicit session',async()=>{
  for(const config of [undefined,{},{enabled:false,profilePath:'/tmp/profile'},{enabled:true}]){
    const browser=createBrowserAdapter(config);
    assert.equal((await browser.check()).status,'unavailable');
    assert.equal((await browser.open('Example/EX-001/A08')).status,'unavailable');
    assert.equal((await browser.submit('Example/EX-001/A08','fixture-one','Continue')).status,'unavailable');
  }
});

test('helper receives only the local browser payload, never the bot token',async t=>{
  const {dir,path}=await helper(t,dir=>[
    `cat > "${dir}/request.json"`,
    `printf 'token=%s\\ndisplay=%s\\n' "\${AM_TELEGRAM_BOT_TOKEN:+set}" "\${DISPLAY:-}" > "${dir}/env.txt"`,
    `printf '{"status":"available","signedIn":true,"url":"https://chatgpt.com/"}\\n'`
  ].join('\n'));
  process.env.AM_TELEGRAM_BOT_TOKEN='must-not-leak';
  t.after(()=>{delete process.env.AM_TELEGRAM_BOT_TOKEN;});
  const browser=createBrowserAdapter({enabled:true,profilePath:'/tmp/profile',display:':20',python:'/bin/sh',helperPath:path});
  const result=await browser.check();
  assert.equal(result.status,'available');
  assert.equal(result.signedIn,true);
  const request=JSON.parse(await readFile(join(dir,'request.json'),'utf8'));
  assert.equal(request.action,'check');
  assert.equal(request.profile,'/tmp/profile');
  assert.equal(request.headless,false);
  const environment=await readFile(join(dir,'env.txt'),'utf8');
  assert.match(environment,/token=\n/);
  assert.match(environment,/display=:20/);
});

test('continuation request carries the attested identity and configured prompt',async t=>{
  const {dir,path}=await helper(t,dir=>[
    `cat > "${dir}/request.json"`,
    `printf '{"status":"sent","stableId":"fixture-one","evidence":"user-message"}\\n'`
  ].join('\n'));
  const browser=createBrowserAdapter({enabled:true,profilePath:'/tmp/profile',python:'/bin/sh',helperPath:path});
  const result=await browser.submit('Example/EX-001/A08','fixture-one','Pokračuj');
  assert.equal(result.status,'sent');
  assert.equal(result.evidence,'user-message');
  const request=JSON.parse(await readFile(join(dir,'request.json'),'utf8'));
  assert.equal(request.action,'continue');
  assert.equal(request.stableId,'fixture-one');
  assert.equal(request.text,'Pokračuj');
  const missingIdentity=await browser.submit('Example/EX-001/A08',null,'Pokračuj');
  assert.equal(missingIdentity.status,'unavailable');
  assert.equal(missingIdentity.reason,'conversation-identity-unverified');
});

test('malformed, failing and missing helpers are reported as failures',async t=>{
  const malformed=await helper(t,()=>`printf 'not json\\n'`);
  const failed=await helper(t,()=>'exit 3');
  const browser=createBrowserAdapter({enabled:true,profilePath:'/tmp/profile',python:'/bin/sh',helperPath:malformed.path});
  assert.deepEqual(await browser.check(),{status:'failed',reason:'malformed-helper-response'});
  const failing=createBrowserAdapter({enabled:true,profilePath:'/tmp/profile',python:'/bin/sh',helperPath:failed.path});
  assert.deepEqual(await failing.check(),{status:'failed',reason:'helper-exited'});
  const missing=createBrowserAdapter({enabled:true,profilePath:'/tmp/profile',python:'/nonexistent/interpreter',helperPath:malformed.path});
  assert.equal((await missing.check()).status,'unavailable');
});

test('a helper that never answers is killed and reported as a timeout',async t=>{
  const {path}=await helper(t,()=>'sleep 30');
  const browser=createBrowserAdapter({enabled:true,profilePath:'/tmp/profile',python:'/bin/sh',helperPath:path,timeoutMs:400,graceMs:200});
  const started=Date.now();
  assert.deepEqual(await browser.check(),{status:'failed',reason:'timeout'});
  assert.ok(Date.now()-started<10000,'helper must be killed promptly');
});
