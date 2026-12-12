import test from 'node:test';
import assert from 'node:assert/strict';
import {projectCloudConfiguration} from '../cloud-configuration.js';
import {sealSyncBase,openSyncBase} from '../cloud-sync-base.js';
import {makeSyncRevision,readSyncRevision,inspectSyncJournal} from '../cloud-sync-journal.js';
import {createCloudSyncRunner} from '../cloud-sync-runner.js';

const password='synthetic-password',accountId='fictional-account';
const payload=(theme='system',language='sk')=>projectCloudConfiguration({profiles:[],theme,language,agents:[],history:[],token:'SYNTHETIC_OWN_TOKEN'},{githubToken:true});
test('encrypted common base is scoped to account and remote revision',async()=>{
  const original=payload();
  const envelope=await sealSyncBase({accountId,revision:'r1',payload:original},password);
  assert.doesNotMatch(JSON.stringify(envelope),/SYNTHETIC|fictional-account/);
  assert.deepEqual(await openSyncBase(envelope,password,accountId),{accountId,revision:'r1',payload:original});
  await assert.rejects(openSyncBase(envelope,password,'other-account'),/different account/);
  await assert.rejects(openSyncBase(envelope,'incorrect',accountId));
});
test('journal detects forks, missing parents, duplicate IDs and cycles',()=>{
  const root={id:'a',parent:null},b={id:'b',parent:'a'},c={id:'c',parent:'a'};
  assert.deepEqual(inspectSyncJournal([]),{status:'ready',head:null});
  assert.deepEqual(inspectSyncJournal([b,root]),{status:'ready',head:b});
  assert.deepEqual(inspectSyncJournal([b,root,c]),{status:'fork',heads:['b','c']});
  for(const journal of [[b],[root,root],[{id:'a',parent:'b'},b]])
    assert.equal(inspectSyncJournal(journal).status,'invalid-journal');
});
function setup(prepareLocal){
  let local=payload(),base=null,records=[],commits=0,appends=0,reads=0,afterAppend=null,failCommit=false;
  const runner=createCloudSyncRunner({accountId,prepareLocal,
    readJournal:async()=>{reads++;return records.slice();},
    appendRevision:async record=>{records.push(record);appends++;if(afterAppend)await afterAppend();},
    readLocal:async()=>structuredClone(local),readBase:async()=>structuredClone(base),
    commitLocal:async({expectedLocal,expectedBase,localPayload,encryptedBase})=>{
      assert.deepEqual(local,expectedLocal);assert.deepEqual(base,expectedBase);
      if(failCommit)throw Error('Local transaction failed');
      local=localPayload;base=encryptedBase;commits++;
    }});
  return {runner,get local(){return local;},get base(){return base;},get commits(){return commits;},get appends(){return appends;},get reads(){return reads;},get records(){return records;},change:p=>{local=p;},onAppend:fn=>{afterAppend=fn;},fail:()=>{failCommit=true;},recover:()=>{failCommit=false;},clear:()=>{records=[];}};
}
test('disabled sync makes no requests; initial upload and independent changes synchronize',async()=>{
  const s=setup();
  assert.deepEqual(await s.runner.run({enabled:false}),{status:'disabled'});
  assert.equal(s.reads,0);
  const first=await s.runner.run({enabled:true,password});
  assert.equal(first.status,'synchronized');assert.equal(s.appends,1);assert.equal(s.commits,1);
  assert.equal((await openSyncBase(s.base,password,accountId)).revision,first.revision);
  s.change(payload('dark','sk'));
  s.records.push(await makeSyncRevision({accountId,id:'other',parent:first.revision,payload:payload('system','en')},password));
  const result=await s.runner.run({enabled:true,password});
  assert.equal(result.status,'synchronized');
  assert.equal(s.local.configuration.preferences.theme,'dark');
  assert.equal(s.local.configuration.preferences.language,'en');
  assert.equal(s.appends,2);
  assert.equal(s.commits,2);
  const last=await readSyncRevision(s.records.at(-1),password,accountId);
  assert.equal(last.parent,'other');
  assert.deepEqual(last.payload,s.local);
});
test('a concurrent append creates a fork without overwriting remote or committing local data',async()=>{
  const s=setup(),first=await s.runner.run({enabled:true,password});
  s.change(payload('dark'));
  s.onAppend(async()=>{s.records.push(await makeSyncRevision({accountId,id:'concurrent',parent:first.revision,payload:payload('light')},password));});
  const result=await s.runner.run({enabled:true,password});
  assert.equal(result.status,'fork');assert.equal(result.heads.length,2);
  assert.equal(s.records.length,3);assert.equal(s.commits,1);
  assert.equal(s.local.configuration.preferences.theme,'dark');
  assert.equal((await openSyncBase(s.base,password,accountId)).revision,first.revision);
});
test('failed local transaction leaves remote revision recoverable, missing base blocks writes',async()=>{
  const s=setup();s.fail();
  await assert.rejects(s.runner.run({enabled:true,password}),/Local transaction failed/);
  assert.equal(s.records.length,1);assert.equal(s.base,null);
  s.recover();
  assert.equal((await s.runner.run({enabled:true,password})).status,'synchronized');
  assert.equal(s.appends,1);assert.equal(s.commits,1);
  s.clear();
  assert.equal((await s.runner.run({enabled:true,password})).status,'base-revision-missing');
  assert.equal(s.appends,1);
});

test('Drive journal namespace never overwrites or reads manual backups',async()=>{
  const {driveSyncJournal}=await import('../drive-backups.js');
  const envelope=await makeSyncRevision({accountId,id:'r',payload:payload()},password);
  const calls=[];
  const files=[{id:'revision',name:'Revision',appProperties:{kind:'agentmason-sync-v1'}},{id:'manual',name:'Manual',appProperties:{kind:'agentmason-manual-v1'}}];
  const response=data=>({ok:true,status:200,json:async()=>data});
  const journal=driveSyncJournal(async(url,options)=>{
    calls.push({url,options});
    if(options.method==='POST')return response({id:'new'});
    if(new URL(url).searchParams.get('alt')==='media')return response(envelope);
    return response({files});
  });
  assert.deepEqual(await journal.readJournal(),[envelope]);
  assert.ok(calls.filter(c=>c.url.includes('alt=media')).every(c=>c.url.includes('/revision?')));
  assert.equal((await journal.appendRevision(envelope)).id,'new');
  const upload=calls.at(-1);
  assert.equal(upload.options.method,'POST');
  assert.match(upload.options.body,/agentmason-sync-v1/);
  assert.doesNotMatch(upload.options.body,/SYNTHETIC_OWN_TOKEN/);
  const failed=driveSyncJournal(async(url)=>new URL(url).searchParams.get('alt')==='media'?{ok:false,status:503}:response({files}));
  await assert.rejects(failed.readJournal(),/503/);
});

test('journal reads all pages and rejects an incomplete Drive search',async()=>{
  const {driveSyncJournal}=await import('../drive-backups.js');
  const envelope=await makeSyncRevision({accountId,id:'r',payload:payload()},password);
  const seen=[];
  const file=id=>({id,appProperties:{kind:'agentmason-sync-v1'}});
  const response=data=>({ok:true,status:200,json:async()=>data});
  const journal=driveSyncJournal(async(url)=>{
    const u=new URL(url);seen.push(u);
    if(u.searchParams.get('alt')==='media')return response(envelope);
    return response(u.searchParams.has('pageToken')?{files:[file('b')]}:{files:[file('a')],nextPageToken:'next'});
  });
  assert.equal((await journal.readJournal()).length,2);
  assert.equal(seen.length,4);
  assert.match(seen[0].searchParams.get('fields'),/incompleteSearch/);
  const incomplete=driveSyncJournal(async()=>response({files:[],incompleteSearch:true}));
  await assert.rejects(incomplete.readJournal(),/Incomplete Drive backup listing/);
});

test('unrepresentable local synchronization plan prevents publication',async()=>{
  const s=setup(async()=>{throw Error('Local synchronization plan cannot be applied exactly');});
  await assert.rejects(s.runner.run({enabled:true,password}),/cannot be applied exactly/);
  assert.equal(s.appends,0);assert.equal(s.commits,0);assert.equal(s.base,null);
});

test('conflict resolution cannot apply a decision from a stale remote revision',async()=>{
  const s=setup();
  const first=await s.runner.run({enabled:true,password});
  s.change(payload('dark'));
  s.records.push(await makeSyncRevision({accountId,id:'other',parent:first.revision,payload:payload('light')},password));
  const review=await s.runner.run({enabled:true,password});
  assert.equal(review.status,'conflict');assert.equal(typeof review.ticket,'string');
  assert.equal(s.commits,1);
  s.records.push(await makeSyncRevision({accountId,id:'newer',parent:'other',payload:payload('light','en')},password));
  const stale=await s.runner.run({enabled:true,password,ticket:review.ticket,choices:{'preference:theme':'local'}});
  assert.equal(stale.status,'review-expired');assert.equal(s.appends,1);assert.equal(s.commits,1);
  const updated=await s.runner.run({enabled:true,password});
  assert.equal(updated.status,'conflict');
  const resolved=await s.runner.run({enabled:true,password,ticket:updated.ticket,choices:{'preference:theme':'local'}});
  assert.equal(resolved.status,'synchronized');assert.equal(s.local.configuration.preferences.theme,'dark');
  assert.equal(s.local.configuration.preferences.language,'en');
});

test('journal validates long reverse-ordered ancestry and disconnected corrupt components',()=>{
  const length=20000;
  const chain=Array.from({length},(_,i)=>({id:'revision-'+i,parent:i===0?null:'revision-'+(i-1)})).reverse();
  assert.deepEqual(inspectSyncJournal(chain),{status:'ready',head:chain[0]});
  const fork={id:'other-head',parent:'revision-100'};
  assert.deepEqual(inspectSyncJournal([...chain,fork]),{status:'fork',heads:['other-head','revision-19999']});
  assert.equal(inspectSyncJournal([...chain,{id:'cycle-a',parent:'cycle-b'},{id:'cycle-b',parent:'cycle-a'}]).status,'invalid-journal');
  assert.equal(inspectSyncJournal([...chain,{id:'orphan',parent:'missing'}]).status,'invalid-journal');
});

test('journal recognizes merge ancestry and retains all immutable branches',()=>{
  const root={id:'a',parent:null},left={id:'b',parent:'a'},right={id:'c',parent:'a'};
  const merge={id:'d',parents:['b','c']},next={id:'e',parent:'d'};
  assert.deepEqual(inspectSyncJournal([merge,right,root,left]),{status:'ready',head:merge});
  assert.deepEqual(inspectSyncJournal([next,merge,right,root,left]),{status:'ready',head:next});
  const concurrent={id:'f',parent:'c'};
  assert.deepEqual(inspectSyncJournal([merge,right,root,left,concurrent]),{status:'fork',heads:['d','f']});
  assert.deepEqual(inspectSyncJournal([merge,right,root,left,concurrent,{id:'g',parents:['d','f']}]),{status:'ready',head:{id:'g',parents:['d','f']}});
  for(const bad of [{id:'d',parents:['b','missing']},{id:'d',parents:['b','b']},{id:'d',parents:['b','d']},{id:'d',parents:['b','c'],parent:null},{id:'d',parents:[]},{id:'d'}])
    assert.equal(inspectSyncJournal([root,left,right,bad]).status,'invalid-journal');
  assert.equal(inspectSyncJournal([root,left,right,{id:'d',parents:['b','e']},{id:'e',parent:'d'}]).status,'invalid-journal');
});
test('encrypted multi-parent revision round trips alongside v1 revisions',async()=>{
  const original=payload();
  const old=await makeSyncRevision({accountId,id:'a',payload:original},password);
  const merged=await makeSyncRevision({accountId,id:'d',parents:['c','b'],payload:original},password);
  assert.deepEqual(await readSyncRevision(old,password,accountId),{id:'a',parent:null,payload:original});
  assert.deepEqual(await readSyncRevision(merged,password,accountId),{id:'d',parents:['b','c'],payload:original});
  for(const parents of [[],['a'],['a','a'],['a','d']])
    await assert.rejects(makeSyncRevision({accountId,id:'d',parents,payload:original},password),/Invalid sync revision identity/);
  await assert.rejects(makeSyncRevision({accountId,id:'d',parent:'a',parents:['b','c'],payload:original},password),/Invalid sync revision identity/);
});

test('fork review is bound to the local state and publishes one immutable merge after explicit choice',async()=>{
  const s=setup();
  s.change(payload('dark'));
  for(const entry of [{id:'root',parent:null,payload:payload()},{id:'left',parent:'root',payload:payload('dark')},{id:'right',parent:'root',payload:payload('light')}])
    s.records.push(await makeSyncRevision({accountId,...entry},password));
  const options={enabled:true,password},key=JSON.stringify(['preference','theme']);
  const review=await s.runner.run(options);
  assert.equal(review.status,'fork-conflict');
  assert.equal(s.commits,0);assert.equal(s.appends,0);
  assert.doesNotMatch(JSON.stringify(review),/SYNTHETIC_OWN_TOKEN/);
  s.change(payload('system'));
  assert.equal((await s.runner.run({...options,ticket:review.ticket,forkChoices:{[key]:'left'}})).status,'review-expired');
  assert.equal(s.appends,0);assert.equal(s.commits,0);
  s.change(payload('dark'));
  const current=await s.runner.run(options);
  const resolved=await s.runner.run({...options,ticket:current.ticket,forkChoices:{[key]:'left'}});
  assert.equal(resolved.status,'synchronized');
  assert.equal(s.records.length,4);assert.equal(s.appends,1);assert.equal(s.commits,1);
  const merged=await readSyncRevision(s.records.at(-1),password,accountId);
  assert.deepEqual(merged.parents,['left','right']);
  assert.deepEqual(merged.payload,s.local);
  assert.equal((await openSyncBase(s.base,password,accountId)).revision,resolved.revision);
});

test('journal download cache re-lists and invalidates on version change, removal or missing metadata',async()=>{
  const {driveSyncJournal}=await import('../drive-backups.js');
  const file=(id,version)=>({id,version,appProperties:{kind:'agentmason-sync-v1'}});
  const envelope=id=>({format:'agentmason.encrypted-configuration',version:1,cipher:'AES-256-GCM',ciphertext:id});
  let entries=[file('a','1'),file('b','2')],media=new Map([['a',envelope('a1')],['b',envelope('b2')]]),reads=[],lists=0;
  const response=data=>({ok:true,status:200,json:async()=>structuredClone(data)});
  const journal=driveSyncJournal(async(url)=>{
    const u=new URL(url);
    if(u.searchParams.get('alt')==='media'){
      const id=u.pathname.split('/').at(-1);reads.push(id);return response(media.get(id));
    }
    lists++;assert.match(u.searchParams.get('fields'),/version/);return response({files:entries});
  });
  const cache=new Map();
  const first=await journal.readJournal({cache});
  assert.deepEqual(first,[envelope('a1'),envelope('b2')]);
  first[0].ciphertext='mutated';
  assert.deepEqual(await journal.readJournal({cache}),[envelope('a1'),envelope('b2')]);
  assert.deepEqual(reads,['a','b']);
  entries=[file('a','2'),file('c',undefined)];media.set('a',envelope('a2'));media.set('c',envelope('c1'));
  assert.deepEqual(await journal.readJournal({cache}),[envelope('a2'),envelope('c1')]);
  assert.equal(cache.has('b'),false);assert.equal(cache.has('c'),false);
  await journal.readJournal({cache});
  assert.deepEqual(reads,['a','b','a','c','c']);
  assert.equal(lists,4);
  await journal.readJournal({cache:new Map()});
  assert.deepEqual(reads,['a','b','a','c','c','a','c']);
});

test('repeated pagination token fails instead of looping or using a partial graph',async()=>{
  const {driveSyncJournal}=await import('../drive-backups.js');
  let calls=0;
  const journal=driveSyncJournal(async()=>{calls++;return {ok:true,status:200,json:async()=>({files:[],nextPageToken:'repeated'})};});
  await assert.rejects(journal.readJournal({cache:new Map()}),/Repeated Drive backup page token/);
  assert.equal(calls,2);
});
