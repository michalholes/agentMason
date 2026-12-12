import test from 'node:test';
import assert from 'node:assert/strict';
import {createAutomaticSync,isSyncSettingMutation} from '../cloud-auto-sync.js';

function setup(){
  let queue=Promise.resolve(),calls=[],next={status:'synchronized'},gate=null;
  const controller=createAutomaticSync({
    enqueue:fn=>{const p=queue.then(fn);queue=p.catch(()=>{});return p;},
    run:async input=>{calls.push(input);if(gate)await gate;return next;}
  });
  return {controller,calls,wait:async()=>{await queue;},result:r=>{next=r;},block:p=>{gate=p;},unblock:()=>{gate=null;}};
}
const credentials={accountId:'fictional-account',password:'synthetic-password',selection:{history:true}};
test('disabled changes do not enqueue; opt-in and manual sync use the same session',async()=>{
  const s=setup();
  s.controller.changed();await s.wait();assert.equal(s.calls.length,0);
  assert.equal((await s.controller.enable(credentials)).status,'synchronized');
  assert.equal(s.controller.status().enabled,true);
  assert.doesNotMatch(JSON.stringify(s.controller.status()),/synthetic-password/);
  s.controller.changed();s.controller.changed();await s.wait();
  assert.equal(s.calls.length,2);
  await s.controller.runNow();assert.equal(s.calls.length,3);
  assert.equal(s.calls[2].accountId,'fictional-account');
  assert.deepEqual(s.calls[2].selection,{history:true});
  s.controller.stop();s.controller.changed();await s.wait();
  assert.equal(s.calls.length,3);assert.equal(s.controller.status().enabled,false);
});
test('conflicts stop automatic runs without silently selecting a winner',async()=>{
  const s=setup();await s.controller.enable(credentials);
  s.result({status:'conflict'});s.controller.changed();await s.wait();
  assert.equal(s.controller.status().enabled,false);assert.equal(s.controller.status().status,'conflict');
  s.controller.changed();await s.wait();assert.equal(s.calls.length,2);
});
test('changes during an active run are coalesced and disabling clears pending work',async()=>{
  const s=setup();await s.controller.enable(credentials);
  let release;const gate=new Promise(resolve=>{release=resolve;});s.block(gate);
  s.controller.changed();await Promise.resolve();
  assert.equal(s.controller.status().running,true);
  s.controller.changed();s.controller.changed();
  s.controller.stop();s.unblock();release();await s.wait();
  assert.equal(s.calls.length,2);assert.equal(s.controller.status().enabled,false);
  assert.equal(s.controller.status().status,'disabled');
});
test('only explicit settings commands request a sync',()=>{
  for(const name of ['settings','profileSave','profileRemove','configurationImport','encryptedBackupImport','add','edit','remove','bulkAdd','clearHistory'])assert.equal(isSyncSettingMutation(name),true);
  for(const name of ['list','check','action','all','prepare','open','cloudSyncRun','cloudSyncEnable','cloudStatus','cloudApply','tick','alarm',undefined])assert.equal(isSyncSettingMutation(name),false);
});
