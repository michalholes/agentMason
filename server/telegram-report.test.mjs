import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openStore} from './store.mjs';
import {validateConfig} from './transport.mjs';
import {pollOnce} from './telegram.mjs';
import {REPORT_PREFIX} from './telegram-report.mjs';
import {GROUP_REPORT_PREFIX} from './group-report.mjs';
import {unavailableBrowser} from './assessment.mjs';

const config=validateConfig({owner:{userId:'12',chatId:'12'},reportBot:{userId:'34',chatId:'34'},projects:{Example:{repository:'example/repo',queuePath:'coordination/QUEUE.json'}}});
const report={eventId:'bot-fixture-1',project:'Example',packageId:'EX-001',role:'A08',status:'Waiting for Continue',summary:'Synthetic',nextStep:'Review'};
const body=REPORT_PREFIX+JSON.stringify(report);
const message=(id,text=body,overrides={})=>({update_id:id,message:{chat:{type:'private',id:34},from:{id:34,is_bot:true},text,...overrides}});
const groupConfig=validateConfig({owner:{userId:'12',chatId:'12'},reportGroup:{userId:'34',chatId:'-56'},projects:config.projects});
const groupBody=GROUP_REPORT_PREFIX+'Project: Example\nPackage: EX-001\nRole: A08\nStatus: Waiting for Continue\nSummary: Synthetic group report\nNext step: Review';
const groupMessage=(updateId,messageId,text=groupBody,overrides={})=>({update_id:updateId,message:{message_id:messageId,chat:{type:'supergroup',id:-56},from:{id:34,is_bot:true},text,...overrides}});
test('private bot reports are opt-in and never become commands or replies',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'am-bot-report-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const path=join(dir,'state.json');
  const store=await openStore(path);
  const updates=[
    message(1,body,{from:{id:99,is_bot:true}}),
    message(2,body,{chat:{type:'group',id:34}}),
    message(3,body,{forward_origin:{type:'user'}}),
    message(4,body,{from:{id:34,is_bot:false}}),
    message(5,'/status'),
    message(6,REPORT_PREFIX+'bad JSON'),
    message(7,REPORT_PREFIX+JSON.stringify({...report,project:'Unknown'})),
    message(8),
    message(9),
    message(10,REPORT_PREFIX+JSON.stringify({...report,summary:'Conflicting'}))
  ];
  let replies=0;
  let queueReads=0;
  const client={getUpdates:async()=>updates,sendReply:async()=>{replies++;}};
  const adapters={readQueue:async()=>{queueReads++;return null;},browser:unavailableBrowser};
  await pollOnce(client,store,config,adapters);
  const recovered=await openStore(path);
  const snapshot=recovered.snapshot();
  assert.equal(Object.keys(snapshot.events).length,1);
  assert.equal(snapshot.agents['Example/EX-001/A08'].report.summary,'Synthetic');
  assert.equal(Object.keys(snapshot.commands).length,0);
  assert.equal(snapshot.lastBotReportOutcome.status,'conflict');
  assert.equal(snapshot.telegramOffset,11);
  assert.equal(replies,0);
  assert.equal(queueReads,0);
  const disabled=await openStore(join(dir,'disabled.json'));
  await pollOnce(client,disabled,{owner:config.owner,projects:config.projects},adapters);
  assert.equal(Object.keys(disabled.snapshot().events).length,0);
});
test('report source must be distinct from owner',()=>{
  assert.throws(()=>validateConfig({...config,reportBot:{userId:'12',chatId:'12'}}));
});
test('group report source requires a bot identity and a negative group chat ID',()=>{
  assert.throws(()=>validateConfig({...config,reportGroup:{userId:'34',chatId:'56'}}));
  assert.throws(()=>validateConfig({...config,reportGroup:{userId:'12',chatId:'-56'}}));
  assert.equal(groupConfig.reportGroup.chatId,'-56');
});
test('opt-in group reports are ingested as inert data, deduplicated, and never replied to',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'am-group-report-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const store=await openStore(join(dir,'state.json'));
  const updates=[
    groupMessage(1,37),
    groupMessage(2,37), // Same Telegram message: stable identity makes it a duplicate.
    groupMessage(3,38,'AM_GROUP_REPORT_V1\nmalformed'),
    groupMessage(4,39,groupBody,{from:{id:99,is_bot:true}}),
    groupMessage(5,40,groupBody,{from:{id:12,is_bot:false}})
  ];
  let replies=0;
  const client={getUpdates:async()=>updates,sendReply:async()=>{replies++;}};
  const adapters={readQueue:async()=>null,browser:unavailableBrowser};
  await pollOnce(client,store,groupConfig,adapters);
  const snapshot=(await openStore(join(dir,'state.json'))).snapshot();
  assert.equal(Object.keys(snapshot.events).length,1);
  assert.equal(snapshot.agents['Example/EX-001/A08'].report.summary,'Synthetic group report');
  assert.deepEqual(snapshot.commands,{});
  assert.equal(snapshot.lastBotReportOutcome.status,'rejected');
  assert.equal(snapshot.telegramOffset,6);
  assert.equal(replies,0);

  const disabled=await openStore(join(dir,'disabled.json'));
  await pollOnce(client,disabled,{owner:config.owner,projects:config.projects},adapters);
  assert.equal(Object.keys(disabled.snapshot().events).length,0);
});
