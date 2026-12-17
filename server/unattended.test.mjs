import test from 'node:test';
import assert from 'node:assert/strict';

import {runUnattendedPass,enqueueReport,enqueueRetry,dueRetries,queueDepth} from './unattended.mjs';

function makeStore(state){
  return {
    snapshot(){return JSON.parse(JSON.stringify(state));},
    async transact(fn){state=fn(state);return state;}
  };
}

const baseConfig={
  owner:{userId:'123',chatId:'123'},
  browser:{enabled:true,autoContinue:true,autoContinueCooldownMs:60000,
           monitoringEnabled:true,profileEnabled:true,prompt:'Pokračuj'},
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

function adapters(submitOutcome={status:'sent',evidence:'user-message'},
  {discoverOutcome=null,packages=null}={}){
  const submitCalls=[];
  const discoverCalls=[];
  const handle={
    readQueue:async()=>({packages:packages??[
      {id:'AM-007',role:'A04',status:'ACTIVE'},
      {id:'AM-020',role:'A08',status:'ACTIVE'}]}),
    browser:{
      check:async()=>({status:'available'}),
      open:async()=>({status:'opened'}),
      discover:async(query,key)=>{
        discoverCalls.push({query,key});
        return discoverOutcome??{status:'not-found'};
      },
      submit:async(key,stableId,text)=>{
        submitCalls.push({key,stableId,text});
        return submitOutcome;
      }
    }
  };
  handle.submitCalls=submitCalls;
  handle.discoverCalls=discoverCalls;
  return handle;
}

test('an enqueued report is processed FIFO and the outcome is recorded',async()=>{
  const a=adapters();
  const store=makeStore({...state});
  const enqueued=await enqueueReport(store,'AgentMason/AM-007/A04','e1');
  assert.equal(enqueued.queued,true);
  assert.equal(queueDepth(store),1);
  const result=await runUnattendedPass(store,baseConfig,a);
  assert.equal(result.attempted,1);
  assert.equal(result.key,'AgentMason/AM-007/A04');
  assert.equal(result.outcome.status,'sent');
  assert.equal(a.submitCalls.length,1);
  assert.equal(a.submitCalls[0].stableId,'conv-id-1');
  assert.equal(a.submitCalls[0].text,'Pokračuj');
  assert.equal(queueDepth(store),0);
  const after=store.snapshot();
  assert.equal(after.autoContinue['AgentMason/AM-007/A04'].status,'sent');
  assert.equal(after.autoContinue['AgentMason/AM-007/A04'].eventId,'e1');
});

test('an empty queue yields no attempt',async()=>{
  const a=adapters();
  const store=makeStore({...state});
  const result=await runUnattendedPass(store,baseConfig,a);
  assert.deepEqual(result,{attempted:0,processed:0,skipped:'queue-empty'});
  assert.equal(a.submitCalls.length,0);
});

test('the pass is disabled without the explicit opt-in flag',async()=>{
  const a=adapters();
  const config={...baseConfig,browser:{...baseConfig.browser,autoContinue:false}};
  const store=makeStore({...state});
  const result=await runUnattendedPass(store,config,a);
  assert.deepEqual(result,{attempted:0,processed:0,skipped:'disabled'});
  assert.equal(a.submitCalls.length,0);
});

test('a duplicate enqueue is rejected, not queued twice',async()=>{
  const a=adapters();
  const store=makeStore({...state});
  await enqueueReport(store,'AgentMason/AM-007/A04','e1');
  const again=await enqueueReport(store,'AgentMason/AM-007/A04','e1');
  assert.equal(again.queued,false);
  assert.equal(again.reason,'already-queued');
  assert.equal(queueDepth(store),1);
  const result=await runUnattendedPass(store,baseConfig,a);
  assert.equal(result.attempted,1);
  assert.equal(a.submitCalls.length,1);
});

test('an agent inside the per-agent cooldown is dropped, not retried',async()=>{
  const a=adapters();
  const now=Date.now();
  const fresh={...state,autoContinue:{'AgentMason/AM-007/A04':{
    at:new Date(now-30_000).toISOString(),status:'sent',eventId:'e0'}}};
  const store=makeStore(fresh);
  await enqueueReport(store,'AgentMason/AM-007/A04','e1');
  const result=await runUnattendedPass(store,baseConfig,a,now);
  assert.deepEqual(result,{attempted:0,processed:0,requeued:true,
    key:'AgentMason/AM-007/A04',skipped:'cooldown'});
  assert.equal(a.submitCalls.length,0);
  assert.equal(queueDepth(store),1);
});

test('a due retry is attempted again on the 2 and 5 minute schedule',async()=>{
  const a=adapters({status:'not-found',reason:'conversation-not-found'});
  const now=Date.now();
  const store=makeStore({...state});
  await enqueueReport(store,'AgentMason/AM-007/A04','e1',now);
  const first=await runUnattendedPass(store,baseConfig,a,now);
  assert.equal(first.attempts,1);
  assert.equal(first.retryable,true);
  assert.equal(first.retryAt,new Date(now+120000).toISOString());
  const afterFirst=store.snapshot();
  assert.equal(afterFirst.autoContinue['AgentMason/AM-007/A04'].attempts,1);
  assert.equal(afterFirst.autoContinue['AgentMason/AM-007/A04'].retryAt,
    new Date(now+120000).toISOString());
  assert.deepEqual(await dueRetries(store,now+60_000),[]);
  assert.deepEqual(await dueRetries(store,now+120_000),['AgentMason/AM-007/A04']);
  await enqueueRetry(store,'AgentMason/AM-007/A04');
  const second=await runUnattendedPass(store,baseConfig,a,now+120_000);
  assert.equal(second.attempts,2);
  assert.equal(second.retryAt,new Date(now+120_000+300_000).toISOString());
  assert.deepEqual(await dueRetries(store,now+400_000),[]);
  assert.deepEqual(await dueRetries(store,now+420_000),['AgentMason/AM-007/A04']);
  await enqueueRetry(store,'AgentMason/AM-007/A04');
  const third=await runUnattendedPass(store,baseConfig,a,now+420_000);
  assert.equal(third.attempts,3);
  assert.equal(third.retryAt,null);
  assert.deepEqual(await dueRetries(store,now+900_000),[]);
});

test('an owner-action failure is never retried',async()=>{
  const a=adapters({status:'unavailable',reason:'human-verification-required'});
  const now=Date.now();
  const store=makeStore({...state});
  await enqueueReport(store,'AgentMason/AM-007/A04','e1',now);
  const result=await runUnattendedPass(store,baseConfig,a,now);
  assert.equal(result.attempts,1);
  assert.equal(result.retryable,false);
  assert.equal(result.retryAt,null);
  assert.deepEqual(await dueRetries(store,now+600_000),[]);
});

test('a locked profile is transient and retries on schedule',async()=>{
  const a=adapters({status:'unavailable',reason:'profile-in-use'});
  const now=Date.now();
  const store=makeStore({...state});
  await enqueueReport(store,'AgentMason/AM-007/A04','e1',now);
  const result=await runUnattendedPass(store,baseConfig,a,now);
  assert.equal(result.attempts,1);
  assert.equal(result.retryable,true);
  assert.equal(result.retryAt,new Date(now+120000).toISOString());
  assert.deepEqual(await dueRetries(store,now+120_000),['AgentMason/AM-007/A04']);
});

test('a new waiting report resets the attempt counter',async()=>{
  const a=adapters({status:'failed',reason:'not-submitted'});
  const now=Date.now();
  const newerReport={...record,eventId:'e1',receivedAt:'2026-01-02T00:00:00.000Z'};
  const older={...state,
    events:{...state.events,'event:e0':{receivedAt:'2026-01-01T00:00:00.000Z',
      report:{...record,eventId:'e0'}},
      'event:e1':{receivedAt:newerReport.receivedAt,report:newerReport}},
    agents:{'AgentMason/AM-007/A04':{receivedAt:newerReport.receivedAt,
      report:newerReport}},
    autoContinue:{'AgentMason/AM-007/A04':{at:new Date(now-60_000).toISOString(),
      status:'failed',reason:'not-submitted',eventId:'e0',attempts:2,
      retryable:true,retryAt:new Date(now-30_000).toISOString()}}};
  const store=makeStore(older);
  await enqueueReport(store,'AgentMason/AM-007/A04','e1',now);
  const result=await runUnattendedPass(store,baseConfig,a,now);
  assert.equal(result.attempts,1);
});

test('a report already auto-continued never enters the queue',async()=>{
  const a=adapters();
  const now=Date.now();
  const continued={...state,autoContinue:{'AgentMason/AM-007/A04':{
    at:new Date(now-10*60_000).toISOString(),status:'sent',eventId:'e1'}}};
  const store=makeStore(continued);
  const enqueued=await enqueueReport(store,'AgentMason/AM-007/A04','e1',now);
  assert.equal(enqueued.queued,false);
  assert.equal(enqueued.reason,'already-continued');
  const result=await runUnattendedPass(store,baseConfig,a,now);
  assert.deepEqual(result,{attempted:0,processed:0,skipped:'queue-empty'});
  assert.equal(a.submitCalls.length,0);
});

test('a newer waiting report makes the agent eligible again',async()=>{
  const a=adapters();
  const now=Date.now();
  const newReport={...record,eventId:'e2',receivedAt:'2026-01-02T00:00:00.000Z'};
  const continued={...state,
    events:{...state.events,'event:e2':{receivedAt:newReport.receivedAt,report:newReport}},
    agents:{'AgentMason/AM-007/A04':{receivedAt:newReport.receivedAt,report:newReport}},
    autoContinue:{'AgentMason/AM-007/A04':{
      at:new Date(now-10*60_000).toISOString(),status:'sent',eventId:'e1'}}};
  const store=makeStore(continued);
  const enqueued=await enqueueReport(store,'AgentMason/AM-007/A04','e2',now);
  assert.equal(enqueued.queued,true);
  const result=await runUnattendedPass(store,baseConfig,a,now);
  assert.equal(result.attempted,1);
  assert.equal(a.submitCalls.length,1);
  const after=store.snapshot();
  assert.equal(after.autoContinue['AgentMason/AM-007/A04'].eventId,'e2');
});

test('an agent without an attested identity is resolved by discovery and continued',async()=>{
  const a=adapters(undefined,{discoverOutcome:{status:'discovered',stableId:'conv-discovered'}});
  const noIdentity={...state,identities:{}};
  const store=makeStore(noIdentity);
  await enqueueReport(store,'AgentMason/AM-007/A04','e1');
  const result=await runUnattendedPass(store,baseConfig,a);
  assert.equal(result.attempted,1);
  assert.equal(result.identitySource,'discovered');
  assert.equal(a.submitCalls.length,1);
  assert.equal(a.submitCalls[0].stableId,'conv-discovered');
  assert.deepEqual(a.discoverCalls,[{query:'AM-007 A04',key:'AgentMason/AM-007/A04'}]);
  const after=store.snapshot();
  assert.equal(after.identities['AgentMason/AM-007/A04'].source,'auto-discovery');
  assert.equal(after.autoContinue['AgentMason/AM-007/A04'].identitySource,'discovered');
});

test('an ambiguous discovery is reported and never sent',async()=>{
  const a=adapters(undefined,{discoverOutcome:{status:'ambiguous',detail:'2 candidates'}});
  const store=makeStore({...state,identities:{}});
  await enqueueReport(store,'AgentMason/AM-007/A04','e1');
  const now=Date.now();
  const result=await runUnattendedPass(store,baseConfig,a,now);
  assert.deepEqual(result,{attempted:0,submitted:false,processed:1,
    key:'AgentMason/AM-007/A04',skipped:'ambiguous-conversation-match',
    detail:null,attempts:1,retryable:true,
    retryAt:new Date(now+120000).toISOString()});
  assert.equal(a.submitCalls.length,0);
  const after=store.snapshot();
  assert.equal(after.identities['AgentMason/AM-007/A04'],undefined);
  assert.equal(after.autoContinue['AgentMason/AM-007/A04'].status,'failed');
});

test('the newest of several matching conversations is selected and reported',async()=>{
  const a=adapters(undefined,{discoverOutcome:{status:'discovered',stableId:'conv-newest',
    evidence:'newest-of-multiple-matches',detail:'2 candidates, newest selected'}});
  const store=makeStore({...state,identities:{}});
  await enqueueReport(store,'AgentMason/AM-007/A04','e1');
  const result=await runUnattendedPass(store,baseConfig,a);
  assert.equal(result.attempted,1);
  assert.equal(a.submitCalls.length,1);
  assert.equal(a.submitCalls[0].stableId,'conv-newest');
  const after=store.snapshot();
  assert.equal(after.autoContinue['AgentMason/AM-007/A04'].detail,
    '2 candidates, newest selected');
});

test('a missing conversation is recorded as a retryable failure and never sent',async()=>{
  const a=adapters();
  const now=Date.now();
  const store=makeStore({...state,identities:{}});
  await enqueueReport(store,'AgentMason/AM-007/A04','e1',now);
  const result=await runUnattendedPass(store,baseConfig,a,now);
  assert.equal(result.submitted,false);
  assert.equal(result.skipped,'no-conversation-found');
  assert.equal(result.attempts,1);
  assert.equal(result.retryAt,new Date(now+120000).toISOString());
  assert.equal(a.submitCalls.length,0);
  const after=store.snapshot();
  assert.equal(after.autoContinue['AgentMason/AM-007/A04'].status,'failed');
  assert.equal(after.autoContinue['AgentMason/AM-007/A04'].attempts,1);
  assert.deepEqual(await dueRetries(store,now+120_000),['AgentMason/AM-007/A04']);
});

test('every attempt and terminal skip is appended to the capped history log',async()=>{
  const a=adapters(undefined,{discoverOutcome:{status:'discovered',stableId:'conv-d'}});
  const store=makeStore({...state,identities:{}});
  await enqueueReport(store,'AgentMason/AM-007/A04','e1');
  await runUnattendedPass(store,baseConfig,a);
  // second pass: terminal skip (already continued)
  const enq=await enqueueReport(store,'AgentMason/AM-007/A04','e1');
  assert.equal(enq.queued,false);
  const log=store.snapshot().autoContinueLog??[];
  assert.equal(log.length,1);
  assert.equal(log[0].kind,'attempt');
  assert.equal(log[0].status,'sent');
  assert.equal(log[0].notified,null);
});

test('any package status is accepted, including an integrated package',async()=>{
  const a=adapters(undefined,{packages:[{id:'AM-007',role:'A04',status:'INTEGRATED'}]});
  const store=makeStore({...state});
  await enqueueReport(store,'AgentMason/AM-007/A04','e1');
  const result=await runUnattendedPass(store,baseConfig,a);
  assert.equal(result.attempted,1);
  assert.equal(result.githubStatus,'INTEGRATED');
  assert.equal(a.submitCalls.length,1);
});

test('a failing GitHub read never blocks a continuation',async()=>{
  const a=adapters();
  a.readQueue=async()=>{throw new Error('GitHub queue unavailable: HTTP 503');};
  const store=makeStore({...state});
  await enqueueReport(store,'AgentMason/AM-007/A04','e1');
  const result=await runUnattendedPass(store,baseConfig,a);
  assert.equal(result.attempted,1);
  assert.equal(result.githubStatus,null);
  assert.equal(a.submitCalls.length,1);
});

test('the FIFO order is preserved across passes',async()=>{
  const a=adapters();
  const other={...record,eventId:'e9',project:'AgentMason',packageId:'AM-020',role:'A08',
    receivedAt:'2026-01-01T01:00:00.000Z'};
  const two={...state,
    events:{...state.events,'event:e9':{receivedAt:other.receivedAt,report:other}},
    agents:{...state.agents,'AgentMason/AM-020/A08':{
      receivedAt:other.receivedAt,report:other}},
    identities:{...state.identities,'AgentMason/AM-020/A08':{
      stableId:'conv-id-2',verifiedAt:'2026-01-01T00:00:00.000Z',source:'manual-supervisor'}}};
  const store=makeStore(two);
  await enqueueReport(store,'AgentMason/AM-020/A08','e9');
  await enqueueReport(store,'AgentMason/AM-007/A04','e1');
  assert.deepEqual(store.snapshot().autoContinueQueue,
    ['AgentMason/AM-020/A08','AgentMason/AM-007/A04']);
  const first=await runUnattendedPass(store,baseConfig,a);
  assert.equal(first.key,'AgentMason/AM-020/A08');
  assert.equal(queueDepth(store),1);
  const second=await runUnattendedPass(store,baseConfig,a);
  assert.equal(second.key,'AgentMason/AM-007/A04');
  assert.equal(queueDepth(store),0);
  assert.equal(a.submitCalls.length,2);
  assert.deepEqual(a.submitCalls.map(c=>c.key),
    ['AgentMason/AM-020/A08','AgentMason/AM-007/A04']);
});

test('an honest failure status is recorded, not upgraded',async()=>{
  const a=adapters({status:'failed',reason:'not-submitted'});
  const store=makeStore({...state});
  await enqueueReport(store,'AgentMason/AM-007/A04','e1');
  const result=await runUnattendedPass(store,baseConfig,a);
  assert.equal(result.outcome.status,'failed');
  const after=store.snapshot();
  assert.equal(after.autoContinue['AgentMason/AM-007/A04'].status,'failed');
  assert.equal(after.autoContinue['AgentMason/AM-007/A04'].reason,'not-submitted');
});
