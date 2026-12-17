import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openStore} from './store.mjs';
import {validateConfig,ingestReport,inventory,handleOwnerUpdate} from './transport.mjs';
import {recordIdentity} from './identity.mjs';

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
test('opening a conversation requires an owner-attested stable identity',async t=>{
  const {store}=await fixture(t);
  await ingestReport(store,report,time,config);
  const key='Example/EX-001/A08';
  let opened=null;
  const browser={check:async()=>({status:'available'}),open:async(...args)=>{opened=args;return {status:'opened'};},submit:async()=>({status:'sent'})};
  const adapters={readQueue:async()=>null,browser};
  const denied=await handleOwnerUpdate(store,update('/open Example/EX-001/A08',1),config,adapters);
  assert.equal(denied.status,'unavailable');
  assert.equal(denied.reason,'Conversation identity unverified');
  assert.equal(opened,null);
  await recordIdentity(store,key,{stableId:'fixture-one',verifiedAt:time,supervisorVerified:true});
  const allowed=await handleOwnerUpdate(store,update('/open Example/EX-001/A08',2),config,adapters);
  assert.equal(allowed.status,'opened');
  assert.deepEqual(opened,[key,'fixture-one']);
  const unknown=await handleOwnerUpdate(store,update('/open Example/EX-999/A01',3),config,adapters);
  assert.equal(unknown.status,'unavailable');
  assert.equal(unknown.reason,'Unknown local agent');
});
test('continuation requires the whole evidence chain and is never implied by a report',async t=>{
  const {store}=await fixture(t);
  await ingestReport(store,report,time,config);
  const key='Example/EX-001/A08';
  let submitted=null;
  const browser={check:async()=>({status:'available'}),open:async()=>({status:'opened'}),submit:async(...args)=>{submitted=args;return {status:'sent'};}};
  const queue=async()=>({packages:[{id:'EX-001',role:'A08',status:'ACTIVE'}]});
  const configured=validateConfig({owner:{userId:'12',chatId:'12'},projects:{Example:{repository:'example/repo',queuePath:'coordination/QUEUE.json'}},browser:{enabled:true,profilePath:'/tmp/am-020-profile',monitoringEnabled:true,profileEnabled:true,prompt:'Continue fixture'}});
  const disabled=await handleOwnerUpdate(store,update('/continue Example/EX-001/A08',1),config,{readQueue:queue,browser});
  assert.equal(disabled.status,'unavailable');
  assert.equal(disabled.reason,'Browser automation not enabled');
  assert.equal(submitted,null);
  const noIdentity=await handleOwnerUpdate(store,update('/continue Example/EX-001/A08',2),configured,{readQueue:queue,browser});
  assert.equal(noIdentity.status,'refused');
  assert.match(noIdentity.reason,/conversation identity unverified/);
  assert.equal(submitted,null);
  await recordIdentity(store,key,{stableId:'fixture-one',verifiedAt:time,supervisorVerified:true});
  const stale=await handleOwnerUpdate(store,update('/continue Example/EX-001/A08',3),configured,{readQueue:async()=>null,browser});
  assert.equal(stale.status,'refused');
  assert.match(stale.reason,/GitHub status unavailable or stale/);
  assert.equal(submitted,null);
  const outcome=await handleOwnerUpdate(store,update('/continue Example/EX-001/A08',4),configured,{readQueue:queue,browser});
  assert.equal(outcome.status,'sent');
  assert.deepEqual(submitted,[key,'fixture-one','Continue fixture']);
});
test('browser configuration is validated before any action',()=>{
  const base={owner:{userId:'12',chatId:'12'},projects:{Example:{repository:'example/repo',queuePath:'coordination/QUEUE.json'}}};
  assert.throws(()=>validateConfig({...base,browser:{enabled:true}}),/profile path/i);
  assert.throws(()=>validateConfig({...base,browser:{enabled:true,profilePath:'relative/path'}}),/absolute/i);
  assert.throws(()=>validateConfig({...base,browser:{enabled:true,profilePath:'/tmp/p',timeoutMs:10}}),/Invalid browser/);
  assert.throws(()=>validateConfig({...base,browser:{enabled:'yes',profilePath:'/tmp/p'}}),/Invalid browser/);
  assert.equal(validateConfig({...base,browser:{enabled:false}}).browser.enabled,false);
});
