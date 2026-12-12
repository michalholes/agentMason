import test from 'node:test';
import assert from 'node:assert/strict';
import {createLocalSyncAdapter} from '../cloud-local-transaction.js';

const sealed={format:'agentmason.encrypted-configuration',ciphertext:'synthetic-ciphertext'};
function setup(applyPayload=(state,payload)=>({...state,preferences:payload.preferences})){
  let state={preferences:{theme:'system'},agents:[{id:'synthetic',mode:'running',cycles:5}],cloudSyncBases:[{accountId:'other',envelope:{ciphertext:'other'}}]},writes=0,fail=false;
  const adapter=createLocalSyncAdapter({accountId:'example',project:s=>({preferences:s.preferences}),applyPayload,
    transaction:fn=>fn(structuredClone(state),async next=>{if(fail)throw Error('Storage failed');state=next;writes++;})});
  return {adapter,get state(){return state;},get writes(){return writes;},change:patch=>{state={...state,...patch};},fail:()=>{fail=true;}};
}
async function request(s){return {expectedLocal:await s.adapter.readLocal(),expectedBase:await s.adapter.readBase(),localPayload:{preferences:{theme:'dark'}},encryptedBase:sealed};}
test('preflight performs no writes; atomic commit preserves unrelated runtime and account bases',async()=>{
  const s=setup(),r=await request(s);
  assert.equal(await s.adapter.prepareLocal(r),true);assert.equal(s.writes,0);
  s.change({agents:[{id:'synthetic',mode:'running',cycles:6}]});
  await s.adapter.commitLocal(r);
  assert.equal(s.writes,1);assert.equal(s.state.agents[0].cycles,6);
  assert.deepEqual(s.state.cloudSyncBases[0],{accountId:'other',envelope:{ciphertext:'other'}});
  assert.deepEqual(await s.adapter.readBase(),sealed);
  assert.equal(s.state.preferences.theme,'dark');
});
test('stale projection or base prevents both preflight and commit',async()=>{
  const s=setup(),r=await request(s);
  s.change({preferences:{theme:'light'}});
  await assert.rejects(s.adapter.prepareLocal(r),/state changed/);
  await assert.rejects(s.adapter.commitLocal(r),/state changed/);
  const fresh=await request(s);
  s.change({cloudSyncBases:[{accountId:'example',envelope:sealed}]});
  await assert.rejects(s.adapter.commitLocal(fresh),/state changed/);
  assert.equal(s.writes,0);
});
test('nonrepresentable plan fails preflight and storage failure does not commit a base',async()=>{
  const s=setup(state=>state),r=await request(s);
  await assert.rejects(s.adapter.prepareLocal(r),/cannot be applied exactly/);
  await assert.rejects(s.adapter.commitLocal(r),/cannot be applied exactly/);
  assert.equal(s.writes,0);
  const t=setup(),valid=await request(t);t.fail();
  await assert.rejects(t.adapter.commitLocal(valid),/Storage failed/);
  assert.equal(t.writes,0);assert.equal(await t.adapter.readBase(),null);
  assert.equal(t.state.preferences.theme,'system');
});
