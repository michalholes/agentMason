import test from 'node:test';
import assert from 'node:assert/strict';
import {createLocalSyncAdapter,applyResolvedSyncState} from '../cloud-local-transaction.js';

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

test('resolved settings replace the profile list exactly and preserve unselected history and runtime',()=>{
  const state={profiles:[{id:'keep'},{id:'remove'}],language:'sk',theme:'system',agents:[{id:'fictional',mode:'running',cycles:5}],history:[{event:'START'}]};
  const payload={configuration:{profiles:[{id:'keep'}],preferences:{language:'en',theme:'dark'}},optional:{}};
  const restore=(incoming,current,selection)=>{
    assert.equal(incoming,payload);
    assert.deepEqual(selection,{});
    return {apply:s=>({...s,profiles:[...s.profiles]})};
  };
  const result=applyResolvedSyncState({state,payload,prepareRestore:restore});
  assert.deepEqual(result.profiles,[{id:'keep'}]);
  assert.equal(result.language,'en');assert.equal(result.theme,'dark');
  assert.equal(result.history,state.history);assert.equal(result.agents,state.agents);
  assert.equal(state.profiles.length,2);
});
test('selected history uses the resolved event list rather than additive restore',()=>{
  const state={profiles:[],agents:[{id:'fictional',mode:'stopped'}],history:[{event:'OLD'},{event:'KEEP'}]};
  const payload={configuration:{profiles:[],preferences:{language:'sk',theme:'system'}},optional:{history:[{event:'KEEP'}]}};
  const restore=(incoming,current,selection)=>{
    assert.deepEqual(selection,{history:true});
    return {apply:s=>({...s,history:[...s.history]})};
  };
  const result=applyResolvedSyncState({state,payload,prepareRestore:restore});
  assert.deepEqual(result.history,[{event:'KEEP'}]);assert.equal(result.agents,state.agents);
  assert.equal(state.history.length,2);
});

test('resolved statistics converge exactly without modifying live counters or runtime',async()=>{
  const {projectCloudConfiguration}=await import('../cloud-configuration.js');
  const {prepareCloudRestore}=await import('../cloud-restore.js');
  const agent=(id,cycles)=>({key:'https://chatgpt.com/c/'+id,url:'https://chatgpt.com/c/'+id,config:{name:id},cycles,lastSent:null,mode:'running',state:'SENDING',dispatch:{signalId:'synthetic'}});
  let state={profiles:[],language:'sk',theme:'system',agents:[agent('local',5),agent('deleted',3)],history:[]},writes=0;
  const live=structuredClone(state.agents);
  const project=s=>projectCloudConfiguration(s,{statistics:true});
  const adapter=createLocalSyncAdapter({accountId:'fictional',project,applyPayload:(s,payload)=>applyResolvedSyncState({state:s,payload,prepareRestore:prepareCloudRestore}),
    transaction:fn=>fn(state,async next=>{state=next;writes++;})});
  const expectedLocal=await adapter.readLocal();
  const localPayload={...expectedLocal,optional:{statistics:[{key:live[0].key,cycles:22,lastSent:1234},{key:'https://chatgpt.com/c/remote',cycles:9,lastSent:null}]}};
  const request={expectedLocal,expectedBase:null,localPayload,encryptedBase:sealed};
  assert.equal(await adapter.prepareLocal(request),true);
  assert.equal(writes,0);
  await adapter.commitLocal(request);
  assert.deepEqual(state.agents,live);
  assert.deepEqual(await adapter.readLocal(),localPayload);
  assert.deepEqual(state.restoredStatistics,localPayload.optional.statistics);
  // An unrelated runtime transition cannot reintroduce a removed snapshot
  // or replace the imported counter with an unchanged live counter.
  state={...state,agents:state.agents.map(a=>({...a,state:'WAITING'}))};
  assert.deepEqual(await adapter.readLocal(),localPayload);
  state={...state,agents:[{...state.agents[0],cycles:6,lastSent:4321},state.agents[1]]};
  assert.deepEqual((await adapter.readLocal()).optional.statistics,[{key:live[0].key,cycles:6,lastSent:4321},localPayload.optional.statistics[1]]);
  assert.equal(state.restoredStatistics[0].cycles,22);
});
