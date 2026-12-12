import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,writeFile,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {applyReport,initialState} from './core.mjs';
import {openStore} from './store.mjs';

const time='2026-01-01T00:00:00Z';
const key='Example/EX-001/A08';
const report={eventId:'fixture-1',project:'Example',packageId:'EX-001',role:'A08',status:'Decision required',summary:'Synthetic',nextStep:'Review'};
function valid(){
  const state=applyReport(initialState(),report,time).state;
  state.commands['telegram:1']={command:{id:'telegram:1',action:'check',target:null},status:'unavailable',replyStatus:'failed'};
  state.identities={[key]:{stableId:'fixture-one',verifiedAt:time,source:'manual-supervisor'}};
  state.telegramOffset=3;
  state.lastBotReportOutcome={updateId:2,status:'recorded'};
  return structuredClone(state);
}
async function fixture(t){
  const dir=await mkdtemp(join(tmpdir(),'am-store-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  return join(dir,'state.json');
}

test('schema-1 snapshots with all valid sections reopen without migration',async t=>{
  const path=await fixture(t);
  const state=valid();
  const raw=JSON.stringify(state)+'\n';
  await writeFile(path,raw);
  const store=await openStore(path);
  assert.deepEqual(store.snapshot(),state);
  assert.equal(await readFile(path,'utf8'),raw);
  const legacy=applyReport(initialState(),report,time).state;
  await writeFile(path,JSON.stringify(legacy));
  assert.deepEqual((await openStore(path)).snapshot(),legacy);
});

test('open rejects malformed nested sections without rewriting the state file',async t=>{
  const path=await fixture(t);
  const cases=[
    ['events',s=>{s.events['event:fixture-1']=null;}],
    ['events',s=>{s.events['event:fixture-1'].report.status='invalid';}],
    ['events',s=>{s.events['event:fixture-1'].receivedAt='invalid';}],
    ['events',s=>{s.events.wrong=s.events['event:fixture-1'];}],
    ['agents',s=>{s.agents[key]={};}],
    ['agents',s=>{s.agents[key].report.summary='Different';}],
    ['agents',s=>{s.agents['Example/EX-002/A08']=s.agents[key];}],
    ['agents',s=>{delete s.events['event:fixture-1'];}],
    ['decisions',s=>{s.decisions['event:fixture-1']=null;}],
    ['decisions',s=>{s.decisions.wrong=s.decisions['event:fixture-1'];}],
    ['commands',s=>{s.commands['telegram:1'].command.id='telegram:2';}],
    ['commands',s=>{s.commands['telegram:1'].command.action='invalid';}],
    ['commands',s=>{s.commands['telegram:1'].command.target=key;}],
    ['commands',s=>{s.commands['telegram:1'].status='invalid';}],
    ['commands',s=>{s.commands['telegram:1'].replyStatus='invalid';}],
    ['identities',s=>{s.identities=null;}],
    ['identities',s=>{s.identities[key].stableId='invalid id';}],
    ['identities',s=>{s.identities[key].verifiedAt=null;}],
    ['identities',s=>{s.identities[key].source='unverified';}],
    ['identities',s=>{s.identities['Example/EX-999/A08']=s.identities[key];}],
    ['telegramOffset',s=>{s.telegramOffset=-1;}],
    ['telegramOffset',s=>{s.telegramOffset='3';}],
    ['lastBotReportOutcome',s=>{s.lastBotReportOutcome.updateId=3;}],
    ['lastBotReportOutcome',s=>{s.lastBotReportOutcome.status='invalid';}],
    ['lastBotReportOutcome',s=>{delete s.telegramOffset;}]
  ];
  for(const [section,mutate] of cases){
    const state=valid();
    // Clone the section records individually to model independent JSON objects.
    const persisted=JSON.parse(JSON.stringify(state));
    mutate(persisted);
    const raw=JSON.stringify(persisted)+'\n';
    await writeFile(path,raw);
    await assert.rejects(openStore(path),{message:'Invalid inventory section: '+section});
    assert.equal(await readFile(path,'utf8'),raw);
  }
});

test('failed transaction preserves durable and in-memory state',async t=>{
  const path=await fixture(t);
  const state=valid();
  const raw=JSON.stringify(state)+'\n';
  await writeFile(path,raw);
  const store=await openStore(path);
  await assert.rejects(store.transact(s=>{s.agents[key]=null;return s;}),/Invalid inventory section: agents/);
  assert.equal(await readFile(path,'utf8'),raw);
  assert.deepEqual(store.snapshot(),state);
  await store.transact(s=>({...s,telegramOffset:4}));
  assert.equal((await openStore(path)).snapshot().telegramOffset,4);
});
