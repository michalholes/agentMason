import test from 'node:test';
import assert from 'node:assert/strict';
import {createCloudUnlockStore} from '../cloud-unlock-store.js';
import {createAutomaticSync} from '../cloud-auto-sync.js';
import {createCloudBridge} from '../cloud-bridge.js';

const credentials={accountId:'fictional',password:'synthetic-password',selection:{history:true}};
function setup(){
  let data={},access=[];
  const storage={
    setAccessLevel:async x=>{access.push(x);},
    get:async key=>({[key]:structuredClone(data[key])}),
    set:async value=>{Object.assign(data,structuredClone(value));},
    remove:async key=>{delete data[key];}
  };
  return {storage,access,get data(){return data;}};
}
test('unlock is session-only and limited to trusted contexts and selected categories',async()=>{
  const s=setup(),store=createCloudUnlockStore(s.storage);
  assert.equal(await store.read(),null);
  await store.save({...credentials,token:'synthetic-token',selection:{history:true,extra:true}});
  const reopened=createCloudUnlockStore(s.storage);
  const saved=await reopened.read();
  assert.equal(saved.accountId,credentials.accountId);assert.equal(saved.password,credentials.password);
  assert.deepEqual(saved.selection,{githubToken:false,inventory:false,history:true,statistics:false});
  assert.doesNotMatch(JSON.stringify(s.data),/synthetic-token|extra/);
  assert.ok(s.access.every(x=>x.accessLevel==='TRUSTED_CONTEXTS'));
  await reopened.clear();assert.equal(await store.read(),null);
});
test('automatic unlock persists only after a successful sync and is cleared on conflict',async()=>{
  const s=setup(),unlockStore=createCloudUnlockStore(s.storage);
  let result={status:'synchronized'};
  const controller=createAutomaticSync({run:async()=>result,enqueue:fn=>Promise.resolve().then(fn),unlockStore});
  await controller.enable(credentials);
  assert.equal((await unlockStore.read()).accountId,'fictional');
  assert.doesNotMatch(JSON.stringify(controller.status()),/synthetic-password/);
  result={status:'conflict'};
  await controller.runNow();
  assert.equal(await unlockStore.read(),null);
  assert.equal(controller.status().enabled,false);
});
test('worker restart resumes only a saved, matching account and disable clears it',async()=>{
  const s=setup(),store=createCloudUnlockStore(s.storage);
  await store.save(credentials);
  let confirmed=null,resumes=0;
  const account={
    status:()=>({account:confirmed}),
    resume:async id=>{resumes++;assert.equal(id,'fictional');return confirmed={id};},
    authorizedFetch:async()=>{throw Error('Unexpected Drive operation');}
  };
  const make=()=>createCloudBridge({account,unlockStore:createCloudUnlockStore(s.storage)});
  const first=make();
  const status=await first.dispatch({type:'cloudStatus'});
  assert.equal(status.automatic.enabled,true);assert.equal(resumes,1);
  assert.doesNotMatch(JSON.stringify(status),/synthetic-password/);
  await first.dispatch({type:'cloudSyncDisable'});
  assert.equal(await store.read(),null);
  assert.equal((await make().dispatch({type:'cloudStatus'})).automatic.enabled,false);
  assert.equal(resumes,1);
});
test('failed account resume clears saved unlock rather than switching accounts',async()=>{
  const s=setup(),store=createCloudUnlockStore(s.storage);await store.save(credentials);
  const account={status:()=>({account:null}),resume:async()=>{throw Error('Confirmed Drive account changed');}};
  const bridge=createCloudBridge({account,unlockStore:store});
  const result=await bridge.dispatch({type:'cloudStatus'});
  assert.equal(result.automatic.enabled,false);
  assert.equal(await store.read(),null);
});
