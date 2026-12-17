import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openStore} from './store.mjs';
import {validateConfig} from './transport.mjs';
import {pollOnce} from './telegram.mjs';
import {GROUP_REPORT_PREFIX} from './group-report.mjs';

const baseConfig=validateConfig({
  owner:{userId:'12',chatId:'12'},
  reportGroup:{userId:'34',chatId:'-56'},
  browser:{enabled:true,profilePath:'/tmp/am-drain-fixture-profile',autoContinue:true,
           autoContinueCooldownMs:60000,
           monitoringEnabled:true,profileEnabled:true,prompt:'Pokračuj'},
  projects:{Example:{repository:'example/repo',queuePath:'coordination/QUEUE.json'}}
});
const groupBody=GROUP_REPORT_PREFIX+
  'Project: Example\nPackage: EX-001\nRole: A08\nStatus: Waiting for Continue\n'+
  'Summary: Synthetic drain report\nNext step: Review';
const groupMessage=(updateId,messageId)=>({update_id:updateId,
  message:{message_id:messageId,chat:{type:'supergroup',id:-56},
           from:{id:34,is_bot:true},text:groupBody}});

function browser(submitOutcome={status:'sent',evidence:'user-message'}){
  return {
    discover:async()=>({status:'discovered',stableId:'conv-fixture',
      evidence:'unique-conversation-match'}),
    submit:async()=>submitOutcome
  };
}

test('a report drains into an attempt and the owner is told the outcome',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'am-drain-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const store=await openStore(join(dir,'state.json'));
  const replies=[];
  const client={getUpdates:async()=>[groupMessage(1,11)],sendReply:async(_chat,text)=>{replies.push(text);}};
  await pollOnce(client,store,baseConfig,{readQueue:async()=>({packages:[]}),browser:browser()});
  assert.equal(replies.length,1);
  assert.match(replies[0],/Unattended continuation for Example\/EX-001\/A08 → sent \[attempt 1\/3\]/);
  assert.doesNotMatch(replies[0],/gave up/);
  assert.equal((store.snapshot().autoContinueQueue??[]).length,0);
});

test('a sent attempt on the final try is never announced as gave up',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'am-drain-final-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const store=await openStore(join(dir,'state.json'));
  const replies=[];
  const client={getUpdates:async()=>[groupMessage(1,11)],sendReply:async(_chat,text)=>{replies.push(text);}};
  await store.transact(state=>{
    const key='Example/EX-001/A08';
    const report={eventId:'final-1',project:'Example',packageId:'EX-001',role:'A08',
      status:'Waiting for Continue',summary:'Synthetic',nextStep:'Review'};
    state.events={'event:final-1':{receivedAt:'2026-01-01T00:00:00.000Z',report}};
    state.agents={[key]:{receivedAt:'2026-01-01T00:00:00.000Z',report}};
    state.autoContinue={[key]:{at:new Date(Date.now()-300000).toISOString(),status:'not-found',
      reason:'conversation-not-found',eventId:'tg-group:-56:11',attempts:2,retryable:true,
      retryAt:new Date(Date.now()-1000).toISOString()}};
    state.autoContinueQueue=[key];
    return state;
  });
  await pollOnce(client,store,baseConfig,{readQueue:async()=>({packages:[]}),
    browser:browser({status:'sent',evidence:'user-message'})});
  assert.match(replies[0],/→ sent \[attempt 3\/3\]/);
  assert.doesNotMatch(replies[0],/gave up/);
});

test('a failed attempt is retried on schedule and each attempt is announced',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'am-drain-retry-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const store=await openStore(join(dir,'state.json'));
  const replies=[];
  const client={getUpdates:async()=>[],sendReply:async(_chat,text)=>{replies.push(text);}};
  const first=async text=>{replies.length=0;
    await pollOnce({getUpdates:async()=>[groupMessage(1,11)],sendReply:async(_c,t)=>{replies.push(t);}},
      store,baseConfig,{readQueue:async()=>({packages:[]}),browser:browser(text)});};
  await first({status:'not-found',reason:'conversation-not-found'});
  assert.match(replies[0],/→ not-found \(conversation-not-found\) \[attempt 1\/3\]/);
  assert.equal(replies.length,1);
  // Not due yet: the queue stays empty and nothing is announced.
  await pollOnce(client,store,baseConfig,{readQueue:async()=>({packages:[]}),browser:browser()});
  assert.equal(replies.length,1); // no new notification while the retry waits
  assert.equal((store.snapshot().autoContinueQueue??[]).length,0);
  // Due: the retry re-enters the queue and the second attempt is announced.
  const last=store.snapshot().autoContinue['Example/EX-001/A08'];
  await store.transact(state=>{
    state.autoContinue['Example/EX-001/A08']={...last,retryAt:new Date(Date.now()-1000).toISOString()};
    return state;
  });
  await pollOnce(client,store,baseConfig,{readQueue:async()=>({packages:[]}),browser:browser()});
  assert.equal(replies.length,2);
  assert.match(replies[1],/\[attempt 2\/3\]/);
});

test('a not-due agent stays queued silently and a resolution failure is announced',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'am-drain-skip-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const store=await openStore(join(dir,'state.json'));
  const replies=[];
  const client={getUpdates:async()=>[groupMessage(1,11)],sendReply:async(_chat,text)=>{replies.push(text);}};
  const adapters={readQueue:async()=>({packages:[]}),browser:{
    discover:async()=>({status:'not-found'}),
    submit:async()=>({status:'sent'})}};
  await pollOnce(client,store,baseConfig,adapters);
  assert.equal(replies.length,1);
  assert.match(replies[0],/not sent: no-conversation-found \[attempt 1\/3\]/);
  // The failure is recorded, scheduled for retry and marked as notified.
  const after=store.snapshot();
  assert.equal(after.autoContinue['Example/EX-001/A08'].status,'failed');
  assert.equal(after.autoContinue['Example/EX-001/A08'].attempts,1);
  assert.deepEqual(after.autoContinueQueue??[],[]);
  const log=after.autoContinueLog??[];
  assert.equal(log.length,1);
  assert.equal(log[0].kind,'attempt');
  assert.equal(log[0].notified,true);
});

test('a queued agent is processed on a later cycle without new updates',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'am-drain-strand-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const store=await openStore(join(dir,'state.json'));
  const now=Date.now();
  const report={eventId:'strand-1',project:'Example',packageId:'EX-001',role:'A08',
    status:'Waiting for Continue',summary:'Synthetic',nextStep:'Review'};
  await store.transact(state=>{
    state.events={'event:strand-1':{receivedAt:'2026-01-01T00:00:00.000Z',report}};
    state.agents={'Example/EX-001/A08':{receivedAt:'2026-01-01T00:00:00.000Z',report}};
    state.autoContinue={'Example/EX-001/A08':{at:new Date(now-600000).toISOString(),
      status:'failed',reason:'conversation-not-found',eventId:'strand-1',
      attempts:1,retryable:true,retryAt:null}};
    state.autoContinueQueue=['Example/EX-001/A08'];
    return state;
  });
  const replies=[];
  const client={getUpdates:async()=>[],sendReply:async(_chat,text)=>{replies.push(text);}};
  await pollOnce(client,store,baseConfig,{readQueue:async()=>({packages:[]}),browser:browser()});
  assert.equal(replies.length,1);
  assert.match(replies[0],/→ sent \[attempt 2\/3\]/);
  assert.equal((store.snapshot().autoContinueQueue??[]).length,0);
  assert.equal(store.snapshot().autoContinue['Example/EX-001/A08'].eventId,'strand-1');
});

test('an agent inside its cooldown is requeued without a notification',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'am-drain-cooldown-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const store=await openStore(join(dir,'state.json'));
  const now=Date.now();
  const report={eventId:'drain-1',project:'Example',packageId:'EX-001',role:'A08',
    status:'Waiting for Continue',summary:'Synthetic',nextStep:'Review'};
  await store.transact(state=>{
    state.events={'event:drain-1':{receivedAt:'2026-01-01T00:00:00.000Z',report}};
    state.agents={'Example/EX-001/A08':{receivedAt:'2026-01-01T00:00:00.000Z',report}};
    state.autoContinue={'Example/EX-001/A08':{at:new Date(now-5000).toISOString(),
      status:'sent',eventId:'drain-0',attempts:1,retryable:false}};
    state.autoContinueQueue=['Example/EX-001/A08'];
    return state;
  });
  const replies=[];
  const client={getUpdates:async()=>[],sendReply:async(_chat,text)=>{replies.push(text);}};
  await pollOnce(client,store,baseConfig,{readQueue:async()=>({packages:[]}),browser:browser()});
  assert.equal(replies.length,0);
  assert.deepEqual(store.snapshot().autoContinueQueue,['Example/EX-001/A08']);
});
