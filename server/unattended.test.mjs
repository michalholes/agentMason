import test from 'node:test';
import assert from 'node:assert/strict';

import {runUnattendedPass} from './unattended.mjs';

function makeStore(state){
  return {
    snapshot(){return JSON.parse(JSON.stringify(state));},
    async transact(fn){state=fn(state);return state;}
  };
}

const baseConfig={
  owner:{userId:'123',chatId:'123'},
  browser:{enabled:true,autoContinue:true,monitoringEnabled:true,profileEnabled:true,
           prompt:'Pokračuj'},
  projects:{AgentMason:{repository:'michalholes/agentMason',queuePath:'coordination/QUEUE.json'}}
};

const record={
  eventId:'e1',project:'AgentMason',packageId:'AM-007',role:'A04',
  status:'Waiting for Continue',receivedAt:'2026-01-01T00:00:00.000Z'
};

const state={
  schema:1,
  events:{'event:e1':{receivedAt:record.receivedAt,report:record}},
  agents:{'AgentMason/AM-007/A04':{receivedAt:record.receivedAt,report:record}},
  decisions:{},commands:{},
  identities:{'AgentMason/AM-007/A04':{stableId:'conv-id-1',
    verifiedAt:'2026-01-01T00:00:00.000Z',source:'manual-supervisor'}}
};


function adapters(submitOutcome={status:'sent',evidence:'user-message'}){
  const submitCalls=[];
  const handle={
    readQueue:async()=>({packages:[{id:'AM-007',role:'A04',status:'ACTIVE'}]}),
    browser:{
      check:async()=>({status:'available'}),
      open:async()=>({status:'opened'}),
      submit:async(key,stableId,text)=>{
        submitCalls.push({key,stableId,text});
        return submitOutcome;
      }
    }
  };
  handle.submitCalls=submitCalls;
  return handle;
}

test('unattended pass submits the neutral prompt and records the outcome',async()=>{
  const a=adapters();
  const store=makeStore({...state});
  const result=await runUnattendedPass(store,baseConfig,a);
  assert.equal(result.attempted,1);
  assert.equal(result.key,'AgentMason/AM-007/A04');
  assert.equal(result.outcome.status,'sent');
  assert.equal(a.submitCalls.length,1);
  assert.equal(a.submitCalls[0].stableId,'conv-id-1');
  assert.equal(a.submitCalls[0].text,'Pokračuj');
  const after=store.snapshot();
  assert.equal(after.autoContinue['AgentMason/AM-007/A04'].status,'sent');
});

test('unattended pass is disabled without the explicit opt-in flag',async()=>{
  const a=adapters();
  const config={...baseConfig,browser:{...baseConfig.browser,autoContinue:false}};
  const store=makeStore({...state});
  const result=await runUnattendedPass(store,config,a);
  assert.deepEqual(result,{attempted:0,skipped:'disabled'});
  assert.equal(a.submitCalls.length,0);
});

test('unattended pass skips an agent inside the cooldown window',async()=>{
  const a=adapters();
  const now=Date.now();
  const fresh={...state,autoContinue:{'AgentMason/AM-007/A04':{
    at:new Date(now-60_000).toISOString(),status:'sent'}}};
  const store=makeStore(fresh);
  const result=await runUnattendedPass(store,baseConfig,a,now);
  assert.deepEqual(result,{attempted:0,skipped:'no-eligible-agent'});
  assert.equal(a.submitCalls.length,0);
});

test('unattended pass allows a retry after the cooldown expires',async()=>{
  const a=adapters();
  const now=Date.now();
  const stale={...state,autoContinue:{'AgentMason/AM-007/A04':{
    at:new Date(now-(31*60*1000)).toISOString(),status:'sent'}}};
  const store=makeStore(stale);
  const result=await runUnattendedPass(store,baseConfig,a,now);
  assert.equal(result.attempted,1);
  assert.equal(a.submitCalls.length,1);
});

test('unattended pass skips an agent without an attested identity',async()=>{
  const a=adapters();
  const noIdentity={...state,identities:{}};
  const store=makeStore(noIdentity);
  const result=await runUnattendedPass(store,baseConfig,a);
  assert.deepEqual(result,{attempted:0,skipped:'no-eligible-agent'});
  assert.equal(a.submitCalls.length,0);
});

test('unattended pass records an honest failure status',async()=>{
  const a=adapters({status:'failed',reason:'not-submitted'});
  const store=makeStore({...state});
  const result=await runUnattendedPass(store,baseConfig,a);
  assert.equal(result.outcome.status,'failed');
  const after=store.snapshot();
  assert.equal(after.autoContinue['AgentMason/AM-007/A04'].status,'failed');
  assert.equal(after.autoContinue['AgentMason/AM-007/A04'].reason,'not-submitted');
});
