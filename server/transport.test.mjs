import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openStore} from './store.mjs';
import {validateConfig,ingestReport,inventory,handleOwnerUpdate} from './transport.mjs';

const config=validateConfig({owner:{userId:'12',chatId:'12'},projects:{Example:{repository:'example/repo',queuePath:'coordination/QUEUE.json'}}});
const report={eventId:'synthetic-1',project:'Example',packageId:'EX-001',role:'A08',status:'Waiting for Continue',summary:'Synthetic',nextStep:'Review'};
const time='2026-01-01T00:00:00Z';
const update=(text,id=1,userId=12)=>({update_id:id,message:{chat:{type:'private',id:12},from:{id:userId,is_bot:false},text}});
async function fixture(t){
  const dir=await mkdtemp(join(tmpdir(),'am-020-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const path=join(dir,'state.json');
  return {path,store:await openStore(path)};
}
test('durable report recovery and duplicate detection',async t=>{
  const {path,store}=await fixture(t);
  assert.equal((await ingestReport(store,report,time,config)).duplicate,false);
  const reopened=await openStore(path);
  assert.equal((await ingestReport(reopened,report,time,config)).duplicate,true);
  assert.equal(Object.keys(reopened.snapshot().agents).length,1);
  await assert.rejects(ingestReport(reopened,{...report,project:'Unknown'},time,config));
});
test('invalid persisted state is not silently discarded',async t=>{
  const {path}=await fixture(t);
  await writeFile(path,'{"schema":999}');
  await assert.rejects(openStore(path));
});
test('owner command executes once and records unavailable browser honestly',async t=>{
  const {path,store}=await fixture(t);
  let calls=0;
  const adapters={readQueue:async()=>null,browser:{check:async()=>{calls++;return {status:'unavailable'};}}};
  assert.equal((await handleOwnerUpdate(store,update('/check',1,13),config,adapters)).status,'ignored');
  assert.equal((await handleOwnerUpdate(store,update('/check'),config,adapters)).status,'unavailable');
  const reopened=await openStore(path);
  assert.equal((await handleOwnerUpdate(reopened,update('/check'),config,adapters)).status,'duplicate');
  assert.equal(calls,1);
  assert.equal(reopened.snapshot().commands['telegram:1'].status,'unavailable');
});
test('read-only project reconciliation does not replace report status',async t=>{
  const {store}=await fixture(t);
  await ingestReport(store,report,time,config);
  const records=await inventory(store,config,async project=>{
    assert.equal(project.repository,'example/repo');
    return {packages:[{id:'EX-001',role:'A08',status:'BLOCKED'}]};
  });
  assert.equal(records[0].githubStatus,'BLOCKED');
  assert.equal(records[0].report.status,'Waiting for Continue');
});
