import {TEST_PROFILE as PROFILE_TEMPLATE} from './fixture-profile.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {newAgent,transition,advance,reserveSignal} from '../core.js';
import {profile} from '../profiles.js';
const copy=x=>structuredClone(x);
const agents=Array.from({length:15},(_,i)=>transition(newAgent(`https://chatgpt.com/c/fixture-${i}`,i+1,{autoContinue:true,delay:0,packageId:`EX-${i}`,github:{enabled:true,repo:'fixture/repo',issue:String(i+1)}},1),'start',2));
let store={watchdog:{agents,history:[],language:'sk',theme:'system',token:'test-token',profiles:[]}};
const tabs=agents.map(a=>({id:a.tabId,url:a.url,title:a.config.packageId,status:'complete'}));
const probes=new Map(tabs.map(t=>[t.id,{kind:'idle',signalId:'signal-'+t.id}]));
const submitted=[],notifications=[],badgeTexts=[],draftRequests=[];let listener,alarmListener,removedListener,createdListener,updatedListener,failTabQuery=false;
const issueOverrides=new Map();
let discoveryPermission=true,discoveryReads=0;
const event=()=>({addListener(){}});
globalThis.chrome={
 storage:{local:{get:async k=>({[k]:copy(store[k])}),set:async o=>{Object.assign(store,copy(o));},setAccessLevel:async()=>{}}},
 permissions:{contains:async()=>discoveryPermission},
 tabs:{query:async()=>{if(failTabQuery)throw Error("fixture tab inventory unavailable");return copy(tabs);},get:async id=>copy(tabs.find(t=>t.id===id)),onRemoved:{addListener:fn=>{removedListener=fn;}},onCreated:{addListener:fn=>{createdListener=fn;}},onUpdated:{addListener:fn=>{updatedListener=fn;}}},
 alarms:{get:async()=>({name:'watchdog-tick'}),create:async()=>{},onAlarm:{addListener:fn=>{alarmListener=fn;}}},
 notifications:{create:async(id,options)=>{notifications.push({id,...options});},onClicked:event()},
 runtime:{id:'fixture',getURL:path=>'chrome-extension://fixture/'+path,onMessage:{addListener:fn=>{listener=fn;}},onInstalled:event(),onStartup:event()},
 action:{onClicked:event(),setBadgeText:async({text})=>{badgeTexts.push(text);},setBadgeBackgroundColor:async()=>{}},
 scripting:{executeScript:async ({target,args})=>{
   const request=args[0],id=target.tabId;
   if(request.action==='send'){
     const persisted=store.watchdog.agents.find(a=>a.tabId===id);
     assert.equal(persisted.state,'SENDING');assert.equal(persisted.dispatch.signalId,request.signalId);assert.ok(persisted.consumedSignals.includes(request.signalId));
     submitted.push(id);return [{result:id===4?{kind:'not_sent',reason:'SEND_UNCERTAIN'}:{kind:'sent'}}];
   }
   if(request.action==='observeDraft'){draftRequests.push({id,...request});assert.equal(request.key,tabs.find(t=>t.id===id).url);assert.equal(request.signal,undefined);}
   return [{result:copy(probes.get(id))}];
 }},
};
globalThis.fetch=async (url,options)=>{
 assert.equal(options.method,'GET');assert.ok(url.startsWith('https://api.github.com/'));
 if(url==='https://api.github.com/repos/fixture/discovery'){discoveryReads++;return {ok:true,json:async()=>({full_name:'fixture/discovery',name:'discovery',default_branch:'trunk'})};}
 if(url.includes('/contents/'))return {ok:true,json:async()=>({type:'file',encoding:'base64',content:Buffer.from(JSON.stringify({tasks:[{id:'EX-085',role:'A03',issue:85,status:url.includes('/fixture/pending/')?'WAITING':'ACTIVE',dependencies:[]}]})).toString('base64')})};
 const id=Number(url.split('/').at(-1));
 return {ok:true,json:async()=>issueOverrides.get(id)??({state:id===3?'closed':'open',labels:id===2?[{name:'WAITING'}]:[{name:'ACTIVE'}]})};
};
await import('../worker.js');
const rpc=(type,extra={})=>new Promise((resolve,reject)=>listener({type,...extra},{id:'fixture',url:'chrome-extension://fixture/dashboard.html'},r=>r.ok?resolve(r.data):reject(Error(r.error))));
test('worker persists 15-agent independent reservations; GitHub wait/stop and missing marker do not send',async()=>{
 probes.set(5,{kind:'idle'});probes.set(6,{kind:'busy'});probes.set(7,{kind:'blocked',reason:'UI_ALERT',alertObservation:{category:'approval-control',blockingReason:'explicit-approval-control',text:'fictional-secret'}});
 await rpc('check');assert.equal(submitted.length,10);assert.ok(![2,3,5,6,7].some(i=>submitted.includes(i)));const s=await rpc('list');assert.equal(s.hasToken,true);assert.equal(s.token,undefined);assert.equal(s.agents.find(a=>a.tabId===2).state,'WAITING');assert.equal(s.agents.find(a=>a.tabId===3).state,'STOPPED');assert.equal(s.agents.find(a=>a.tabId===4).state,'PAUSED');assert.equal(s.agents.find(a=>a.tabId===5).reason,'SIGNAL_MISSING');assert.equal(s.agents.find(a=>a.tabId===6).state,'GENERATING');assert.equal(s.agents.find(a=>a.tabId===7).state,'PAUSED');const alert=s.agents.find(a=>a.tabId===7).diagnostics.alertObservation;assert.equal(alert.category,'approval-control');assert.equal(alert.blockingReason,'explicit-approval-control');assert.ok(Number.isFinite(alert.checkedAt));assert.equal(alert.text,undefined);assert.equal(s.agents.reduce((n,a)=>n+a.cycles,0),9);
 await rpc('check');assert.equal(submitted.length,10); // same markers never replay
 probes.set(1,{kind:'idle',signalId:'new-signal'});await rpc('check');assert.equal(submitted.filter(i=>i===1).length,2);
});
test('worker recovers persisted uncertain dispatch without replay',async()=>{
 const a=store.watchdog.agents.find(a=>a.tabId===1);const ready=advance(a,{kind:'idle',signalId:'restart-signal'},{kind:'ready',status:'ACTIVE'},Date.now());Object.assign(a,reserveSignal(ready));probes.set(1,{kind:'idle',signalId:'restart-signal'});
 const previous=submitted.length;const s=await rpc('list');const restored=s.agents.find(a=>a.tabId===1);assert.equal(restored.reason,'SEND_UNCERTAIN_RESTART');assert.equal(restored.mode,'paused');assert.ok(restored.consumedSignals.includes('restart-signal'));await rpc('action',{id:restored.id,action:'resume'});await rpc('check');assert.equal(submitted.length,previous);
});

test('worker discovers a newly titled conversation, preserves signal gating and manual removal',async()=>{
 const p=profile({...PROFILE_TEMPLATE,project:'g-p-fixture',autoRegister:true,autoStart:true,github:{...PROFILE_TEMPLATE.github,repo:'fixture/auto'}});
 await rpc('profileSave',{profile:p});
 const t={id:100,title:'ChatGPT',url:'https://chatgpt.com/g/g-p-fixture-project/c/new-chat',status:'complete'};
 tabs.push(t);probes.set(t.id,{kind:'idle',signalReason:'SIGNAL_MISSING'});
 await rpc('check');assert.ok(!store.watchdog.agents.some(a=>a.tabId===100));
 t.title='Prevezmi EX-085';await rpc('check');
 const a=store.watchdog.agents.find(a=>a.tabId===100);assert.ok(a);assert.equal(a.mode,'running');assert.equal(a.reason,'SIGNAL_MISSING');assert.equal(a.cycles,0);assert.ok(!submitted.includes(100));
 await rpc('action',{id:a.id,action:'stop'});await rpc('check');assert.equal(store.watchdog.agents.find(x=>x.id===a.id).mode,'stopped');
 await rpc('remove',{id:a.id});await rpc('check');assert.ok(!store.watchdog.agents.some(x=>x.tabId===100));
 assert.ok(store.watchdog.registrationExcluded.includes(a.key));assert.ok(!submitted.includes(100));
});

function fixtureAgent(id,{pkg=`QA-${id}`,status='REVIEW',mode='running',reason='',marker='prior-'+id,issue=id}={}){
 const t={id,url:`https://chatgpt.com/c/reopen-${id}`,title:pkg,status:'complete'};tabs.push(t);probes.set(id,{kind:'idle',signalId:marker});
 issueOverrides.set(issue,{state:'open',labels:[{name:status}]});
 const a={...transition(newAgent(t.url,t.id,{autoContinue:true,delay:0,packageId:pkg,github:{enabled:true,repo:'fixture/reopen',issue:String(issue)}},1),'start',2),mode,state:mode==='stopped'?'STOPPED':mode==='paused'?'PAUSED':'CHECKING',reason,cycles:3,lastSent:100};
 store.watchdog.agents.push(a);return a;
}
const stateOf=a=>store.watchdog.agents.find(x=>x.id===a.id);
const mark=(a,label)=>issueOverrides.set(Number(a.config.github.issue),{state:'open',labels:[{name:label}]});
test('worker polls GitHub-stopped packages and resumes without replaying prior marker or resetting cycles',async()=>{
 const a=fixtureAgent(501);await rpc('check');assert.equal(stateOf(a).reason,'GH_STOP');assert.equal(stateOf(a).stopSignalId,'prior-501');
 mark(a,'WAITING');await rpc('check');assert.equal(stateOf(a).mode,'stopped');mark(a,'ACTIVE');await rpc('check');
 assert.equal(stateOf(a).mode,'running');assert.equal(stateOf(a).reason,'SIGNAL_BEFORE_REOPEN');assert.equal(stateOf(a).cycles,3);assert.equal(stateOf(a).lastSent,100);assert.ok(!submitted.includes(501));
 assert.ok(store.watchdog.history.some(h=>h.packageId===a.config.packageId&&h.event==='AUTO_REOPENED'));
 probes.set(501,{kind:'idle',signalId:'fresh-501'});await rpc('check');assert.equal(submitted.filter(i=>i===501).length,1);assert.equal(stateOf(a).cycles,4);await rpc('check');assert.equal(submitted.filter(i=>i===501).length,1);
});
test('worker restores legacy stopped entries while rejecting ambiguous old marker',async()=>{
 const a=fixtureAgent(502,{status:'ACTIVE',mode:'stopped',reason:'GH_STOP'});await rpc('check');assert.equal(stateOf(a).reason,'SIGNAL_BEFORE_REOPEN');assert.ok(!submitted.includes(502));assert.equal(stateOf(a).cycles,3);
});
test('worker does not reopen manual stop, pauses or uncertain sends',async()=>{
 const a=fixtureAgent(503,{status:'ACTIVE',mode:'stopped',reason:'USER'});const b=fixtureAgent(504,{status:'ACTIVE',mode:'paused',reason:'SEND_UNCERTAIN'});const c=fixtureAgent(505,{status:'ACTIVE',mode:'paused',reason:'UI_ALERT'});
 await rpc('check');for(const x of [a,b,c]){assert.equal(stateOf(x).mode,x.mode);assert.equal(stateOf(x).reason,x.reason);assert.ok(!submitted.includes(x.tabId));}
});
test('manual Stop on an already GitHub-stopped entry cancels reopening',async()=>{
 const a=fixtureAgent(506);await rpc('check');assert.equal(stateOf(a).reason,'GH_STOP');await rpc('action',{id:a.id,action:'stop'});mark(a,'ACTIVE');await rpc('check');assert.equal(stateOf(a).reason,'USER');assert.ok(!submitted.includes(506));
});
test('worker does not silently select duplicate reactivation candidates',async()=>{
 const a=fixtureAgent(507,{pkg:'QA-507'}),b=fixtureAgent(508,{pkg:'QA-507'});
 await rpc('check'); // running duplicate guard pauses them; simulate historical terminal records
 for(const x of [a,b])Object.assign(stateOf(x),{mode:'stopped',state:'STOPPED',reason:'GH_STOP'});
 mark(a,'ACTIVE');mark(b,'ACTIVE');await rpc('check');assert.equal(stateOf(a).mode,'stopped');assert.equal(stateOf(b).mode,'stopped');assert.ok(!submitted.includes(507)&&!submitted.includes(508));
});
test('reopened worker still pauses when UI is blocked',async()=>{
 const a=fixtureAgent(509);await rpc('check');mark(a,'ACTIVE');probes.set(509,{kind:'blocked',reason:'UI_ALERT'});await rpc('check');assert.equal(stateOf(a).mode,'paused');assert.equal(stateOf(a).reason,'UI_ALERT');assert.ok(!submitted.includes(509));
});
test('bulk Stop cancels pending automatic reopening too',async()=>{
 const a=fixtureAgent(510);await rpc('check');assert.equal(stateOf(a).reason,'GH_STOP');await rpc('all',{action:'stop'});mark(a,'ACTIVE');await rpc('check');assert.equal(stateOf(a).reason,'USER');assert.ok(!submitted.includes(510));
});

test('scheduled alarm reopens an eligible agent without a dashboard command',async()=>{
 const a=fixtureAgent(511);await rpc('check');assert.equal(stateOf(a).reason,'GH_STOP');mark(a,'ACTIVE');stateOf(a).lastCheck=0;
 alarmListener({name:'watchdog-tick'});await rpc('list'); // serialized behind the alarm
 assert.equal(stateOf(a).mode,'running');assert.equal(stateOf(a).reason,'SIGNAL_BEFORE_REOPEN');assert.equal(stateOf(a).cycles,3);assert.ok(!submitted.includes(511));
});

test('public fresh install has no configured projects; existing local profiles survive unchanged',async()=>{
 const previous=copy(store.watchdog);try{
 delete store.watchdog;const fresh=await rpc('list');assert.deepEqual(fresh.profiles,[]);assert.equal(fresh.hasToken,false);
 store.watchdog=copy(previous);const p=profile({...PROFILE_TEMPLATE,autoRegister:true,autoStart:true});store.watchdog.profiles=[p];
 const existing=await rpc('list');assert.deepEqual(existing.profiles,[p]);assert.equal(existing.hasToken,!!previous.token);assert.equal(existing.agents.length,previous.agents.length);
 }finally{store.watchdog=previous;}
});


test('worker exposes pending discovery without creating an agent or submitting a message',async()=>{
 const p=profile({...PROFILE_TEMPLATE,id:'pending',name:'Example Pending',project:'g-p-pending',autoRegister:true,autoStart:true,github:{...PROFILE_TEMPLATE.github,repo:'fixture/pending'}});
 await rpc('profileSave',{profile:p});
 const t={id:777,title:'Pending EX-085',url:'https://chatgpt.com/g/g-p-pending-example/c/pending-fixture',status:'complete'};
 tabs.push(t);
 probes.set(t.id,{kind:'idle',signalId:'fixture-pending'});
 try{
  await rpc('check');const s=await rpc('list');
  const r=s.pendingDiscovery.find(x=>x.profileId===p.id);assert.ok(r);assert.equal(r.title,t.title);assert.equal(r.status,'WAITING');assert.equal(r.reason,'AWAITING_READY_STATUS');assert.ok(s.pendingDiscoveryCheckedAt>0);
  assert.ok(!s.agents.some(x=>x.tabId===t.id));assert.ok(!submitted.includes(t.id));
  tabs.splice(tabs.indexOf(t),1);assert.ok(!(await rpc('list')).pendingDiscovery.some(x=>x.profileId===p.id));
  await rpc('profileRemove',{profileId:p.id});assert.ok(!store.watchdog.pendingDiscovery.some(x=>x.profileId===p.id));
 }finally{const i=tabs.indexOf(t);if(i>=0)tabs.splice(i,1);probes.delete(t.id);}
});

test('global automation off persists without modifying profiles or preventing manual monitoring',async()=>{
 const p=profile({...PROFILE_TEMPLATE,id:'global-off-profile',project:'g-p-globaloff',autoRegister:true,autoStart:true,github:{...PROFILE_TEMPLATE.github,repo:'fixture/globaloff'}});
 await rpc('profileSave',{profile:p});
 const active=fixtureAgent(900,{status:'ACTIVE',marker:'off-marker'});
 const stopped=fixtureAgent(901,{status:'ACTIVE',mode:'stopped',reason:'GH_STOP'});
 const t={id:902,title:'Prevezmi EX-085',url:'https://chatgpt.com/g/g-p-globaloff/c/global-off-new',status:'complete'};
 tabs.push(t);probes.set(t.id,{kind:'idle'});
 const before=submitted.length;
 await rpc('settings',{automationEnabled:false});
 await rpc('check');
 assert.equal((await rpc('list')).automationEnabled,false);
 assert.equal(stateOf(active).mode,'running');assert.equal(stateOf(active).state,'READY');
 assert.equal(stateOf(stopped).mode,'stopped');assert.ok(!store.watchdog.agents.some(x=>x.tabId===902));
 assert.equal(submitted.length,before);
 assert.deepEqual(store.watchdog.profiles.find(x=>x.id===p.id),p);
 await rpc('action',{id:active.id,action:'stop'});await rpc('action',{id:active.id,action:'start'});await rpc('check');
 assert.equal(stateOf(active).mode,'running');assert.equal(submitted.length,before);
 await rpc('settings',{automationEnabled:true});
 assert.equal((await rpc('list')).automationEnabled,true);
 assert.deepEqual(store.watchdog.profiles.find(x=>x.id===p.id),p);
 await rpc('check');assert.equal(store.watchdog.agents.find(x=>x.tabId===902)?.mode,'running');
});

test('diagnostic alerts do not initiate continuation without the required signal',async()=>{
 const a=fixtureAgent(903,{status:'ACTIVE'});probes.set(a.tabId,{kind:'idle',diagnosticCount:2});
 await rpc('settings',{diagnosticSettings:{inactivityMinutes:1,generationMinutes:2}});
 await rpc('check');
 const d=stateOf(a).diagnostics;assert.ok(Number.isFinite(d.lastSuccessfulCheck));
 d.idleSince=Date.now()-120000;
 const row=(await rpc('list')).agents.find(x=>x.id===a.id);
 assert.ok(row.diagnosticAlerts.includes('INACTIVITY'));
 await rpc('check');
 assert.ok(!submitted.includes(a.tabId));
 const t=tabs.find(x=>x.id===a.tabId);t.discarded=true;
 assert.ok((await rpc('list')).agents.find(x=>x.id===a.id).diagnosticAlerts.includes('TAB_DISCARDED'));
 t.discarded=false;
});
test('worker persists GitHub backoff and manual checks cannot bypass the deadline',async()=>{
 const a=fixtureAgent(904,{status:'ACTIVE',marker:'rate-limited-marker'});
 const fetcher=globalThis.fetch;let calls=0;
 try{
  globalThis.fetch=async()=>{calls++;return {ok:false,status:429,headers:{get:k=>k==='retry-after'?'120':null}};};
  await rpc('check');
  assert.equal(calls,1);
  assert.ok(store.githubHealth.backoffUntil>Date.now());
  assert.equal(stateOf(a).githubState.kind,'unknown');
  assert.ok(!submitted.includes(a.tabId));
  await rpc('check');assert.equal(calls,1);
  assert.ok((await rpc('list')).githubHealth.backoffUntil>Date.now());
 }finally{globalThis.fetch=fetcher;delete store.githubHealth;delete store.watchdog.githubHealth;}
});

test('archive preserves completed conversation data and explicit restore leaves it stopped',async()=>{
 const a=fixtureAgent(950,{status:'DONE',mode:'stopped',reason:'GH_STOP'});
 const before=copy(stateOf(a)),previous=submitted.filter(i=>i===950).length;
 await rpc('archive',{id:a.id});
 assert.ok(Number.isFinite(stateOf(a).archivedAt));
 assert.equal(stateOf(a).cycles,before.cycles);
 assert.equal(stateOf(a).lastSent,before.lastSent);
 assert.equal(stateOf(a).key,before.key);
 assert.deepEqual(stateOf(a).config,before.config);
 assert.deepEqual(stateOf(a).githubState,before.githubState);
 await assert.rejects(rpc('action',{id:a.id,action:'start'}),/Restore archived/);
 mark(a,'ACTIVE');await rpc('check');
 assert.equal(stateOf(a).mode,'stopped');
 const previousAgents=copy(store.watchdog.agents);
 try{
   store.watchdog.agents=[stateOf(a)];
   await rpc('all',{action:'start'});
   assert.equal(stateOf(a).mode,'stopped');
 }finally{store.watchdog.agents=previousAgents;}
 await rpc('restore',{id:a.id});
 assert.equal(stateOf(a).archivedAt,undefined);
 assert.equal(stateOf(a).reason,'USER');
 assert.equal(stateOf(a).cycles,before.cycles);
 await rpc('check');
 assert.equal(stateOf(a).mode,'stopped');
 assert.equal(submitted.filter(i=>i===950).length,previous);
 assert.ok(store.watchdog.history.some(h=>h.packageId===a.config.packageId&&h.event==='ARCHIVED'));
 assert.ok(store.watchdog.history.some(h=>h.packageId===a.config.packageId&&h.event==='RESTORED'));
});
test('archive does not stop or change an active conversation',async()=>{
 const a=fixtureAgent(951,{status:'WAITING'});
 const before=copy(stateOf(a));
 await assert.rejects(rpc('archive',{id:a.id}),/Only stopped/);
 assert.deepEqual(stateOf(a),before);
});

test('worker persists opt-in sound settings and alerts only on a new actionable event',async()=>{
 const a=fixtureAgent(952,{status:'ACTIVE'});
 probes.set(a.tabId,{kind:'blocked',reason:'UI_ALERT'});
 await rpc('settings',{soundSettings:{monitoring:true,tab:false,github:false}});
 assert.deepEqual((await rpc('list')).soundSettings,{monitoring:true,tab:false,github:false});
 const count=()=>notifications.filter(n=>n.id==='aw-'+a.id&&!n.silent).length;
 const initial=count();
 await rpc('check');
 assert.equal(stateOf(a).mode,'paused');
 assert.equal(count(),initial+1);
 await rpc('check');
 assert.equal(count(),initial+1);
 assert.ok(Number(badgeTexts.at(-1))>0);
 await rpc('action',{id:a.id,action:'stop'});
 await rpc('settings',{soundSettings:{monitoring:false}});
 const b=fixtureAgent(953,{status:'ACTIVE'});
 probes.set(b.tabId,{kind:'blocked',reason:'UI_ALERT'});
 await rpc('check');
 assert.equal(notifications.find(n=>n.id==='aw-'+b.id)?.silent,true);
});

test('worker reports a new GitHub polling failure while stopped for review and clears it on recovery',async()=>{
 const originalStore=copy(store),fetcher=globalThis.fetch;
 const a=fixtureAgent(954,{status:'REVIEW',mode:'stopped',reason:'GH_STOP'});
 const manual=fixtureAgent(955,{status:'REVIEW',mode:'stopped',reason:'USER'});
 const archived=fixtureAgent(956,{status:'REVIEW',mode:'stopped',reason:'ARCHIVED'});
 try{
  store.watchdog.agents=[stateOf(a),stateOf(manual),{...stateOf(archived),archivedAt:1}];
  store.watchdog.profiles=[];
  store.watchdog.automationEnabled=true;
  store.watchdog.soundSettings={github:true,tab:false,monitoring:false};
  delete store.githubHealth;delete store.watchdog.githubHealth;
  const count=()=>notifications.filter(n=>n.id==='aw-'+a.id&&!n.silent).length;
  const initial=count(),sent=submitted.length;
  await rpc('check');
  assert.equal(stateOf(a).githubState.status,'REVIEW');
  assert.equal(badgeTexts.at(-1),'');
  const requests=[];
  globalThis.fetch=async(url,options)=>{
   requests.push(url);
   if(url.endsWith('/issues/954'))throw Error('fixture network unavailable');
   return fetcher(url,options);
  };
  await rpc('check');
  assert.equal(stateOf(a).mode,'stopped');
  assert.equal(stateOf(a).reason,'GH_STOP');
  assert.equal(stateOf(a).githubState.kind,'unknown');
  assert.equal(badgeTexts.at(-1),'1');
  assert.equal(count(),initial+1);
  await rpc('check');
  assert.equal(count(),initial+1);
  assert.equal(badgeTexts.at(-1),'1');
  assert.ok(requests.length>0&&requests.every(url=>url.endsWith('/issues/954')));
  globalThis.fetch=fetcher;
  await rpc('check');
  assert.equal(stateOf(a).githubState.status,'REVIEW');
  assert.equal(badgeTexts.at(-1),'');
  assert.equal(count(),initial+1);
  assert.equal(submitted.length,sent);
 }finally{globalThis.fetch=fetcher;store=originalStore;}
});

test('explicit read-only project overview returns queue metadata without modifying inventory or history',async()=>{
 const previous=copy(store.watchdog),fetcher=globalThis.fetch;
 const p=profile({...PROFILE_TEMPLATE,id:'intelligence-fixture',autoRegister:false,autoStart:false,github:{...PROFILE_TEMPLATE.github,repo:'fixture/intelligence'}});
 try{
  store.watchdog.profiles=[p];store.watchdog.githubHealth={};delete store.githubHealth;
  const before=copy(store.watchdog.agents),history=copy(store.watchdog.history),sends=submitted.length;
  const requests=[];
  globalThis.fetch=async (url,options)=>{
    requests.push({url,method:options.method});
    return {ok:true,json:async()=>({type:'file',encoding:'base64',content:Buffer.from(JSON.stringify({tasks:[
      {id:'EX-085',status:'REVIEW',issue:85,pr:12,dependencies:['EX-086']},{id:'EX-086',status:'DONE'}]})).toString('base64')})};
  };
  const result=await rpc('projectOverview',{profileId:p.id});
  assert.equal(result.total,2);assert.equal(result.reviewBacklog,1);assert.equal(result.withoutMonitoredConversation,2);
  assert.equal(result.packages[0].issue.url,'https://github.com/fixture/intelligence/issues/85');
  assert.equal(result.packages[0].pr.url,'https://github.com/fixture/intelligence/pull/12');
  assert.equal(result.packages[1].pr.state,'missing');
  assert.equal(requests.length,1);assert.equal(requests[0].method,'GET');
  assert.match(requests[0].url,/^https:\/\/api\.github\.com\/repos\/fixture\/intelligence\/contents\//);
  assert.equal(result.token,undefined);assert.deepEqual(store.watchdog.agents,before);assert.deepEqual(store.watchdog.history,history);
  assert.equal(submitted.length,sends);
  await assert.rejects(rpc('projectOverview',{profileId:'not-configured'}),/Profile not found/);
  assert.equal(requests.length,1);
 }finally{store.watchdog=previous;globalThis.fetch=fetcher;}
});

test('explicit profile discovery respects permission and does not change configuration',async()=>{
  const before=copy(store.watchdog);
  const count=discoveryReads;
  discoveryPermission=false;
  await assert.rejects(rpc('profileDiscovery',{action:'repository',repo:'fixture/discovery'}),/permission denied/);
  assert.equal(discoveryReads,count);
  discoveryPermission=true;
  const result=await rpc('profileDiscovery',{action:'repository',repo:'fixture/discovery'});
  assert.deepEqual(result,{repo:'fixture/discovery',name:'discovery',branch:'trunk'});
  assert.equal(discoveryReads,count+1);
  assert.deepEqual(store.watchdog,before);
});

async function withBulkFixture(run){
 const oldStore=store,oldTabs=copy(tabs),oldFetch=globalThis.fetch;
 const p=profile({...PROFILE_TEMPLATE,id:'bulk-fixture',name:'Bulk fixture',project:'g-p-bulkfixture',autoRegister:true,autoStart:true,github:{...PROFILE_TEMPLATE.github,repo:'fixture/bulk'}});
 const rows=[
  {id:'EX-101',status:'READY',issue:101,role:'A01',dependencies:[]},
  {id:'EX-102',status:'WAITING',issue:102,role:'A02',dependencies:['EX-101']},
  {id:'EX-103',status:'PARTIAL',issue:103,role:'A03',dependencies:[]},
  {id:'EX-104',status:'READY',issue:104,role:'A04',dependencies:[]},
  {id:'EX-105',status:'READY',issue:105,role:'A05',dependencies:[]},
  {id:'EX-106',status:'CUSTOM',issue:106,role:'A06',dependencies:[]},
  {id:'EX-107',status:'DONE',issue:107,role:'A07',dependencies:[]}
 ];
 const control={queueUnavailable:false,mutate:null};
 const baseTabs=rows.map((r,i)=>({id:7100+i,title:'Fixture '+r.id,url:'https://chatgpt.com/g/g-p-bulkfixture/c/bulk-'+i,status:'complete'}));
 store={watchdog:{agents:[],history:[],language:'en',theme:'system',token:'test-token',profiles:[p],automationEnabled:true}};
 tabs.splice(0,tabs.length,...baseTabs);
 const before=submitted.length;
 globalThis.fetch=async (url,options)=>{
  assert.equal(options.method,'GET');
  if(url.includes('/contents/')){
   if(control.queueUnavailable)throw Error('fixture network unavailable');
   return {ok:true,json:async()=>({type:'file',encoding:'base64',content:Buffer.from(JSON.stringify({tasks:rows})).toString('base64')})};
  }
  const id=Number(url.split('/').at(-1));
  if(control.mutate)control.mutate(id);
  if(id===104)throw Error('fixture issue unavailable');
  return {ok:true,json:async()=>({state:id===105?'closed':'open',labels:[]})};
 };
 const scan=()=>rpc('discover',{profileId:p.id});
 const add=(rs)=>rpc('bulkAdd',{profileId:p.id,tabIds:rs.map(r=>r.tabId),selections:rs.map(({tabId,key,packageId,config,scanMapping})=>({tabId,key,packageId,config,scanMapping}))});
 try{await run({p,rows,control,scan,add,baseTabs});assert.equal(submitted.length,before,'bulk addition must not dispatch a prompt');}
 finally{store=oldStore;tabs.splice(0,tabs.length,...oldTabs);globalThis.fetch=oldFetch;}
}

test('explicit bulk add starts monitoring ready, waiting, partial, unknown and failed-check packages without dispatch',async()=>{
 await withBulkFixture(async ({scan,add})=>{
  const rs=await scan();
  const result=await add(rs);
  assert.deepEqual({count:result.count,started:result.started,stopped:result.stopped,skipped:result.skipped},{count:6,started:5,stopped:1,skipped:1});
  const agents=store.watchdog.agents;
  for(const id of ['EX-101','EX-102','EX-103','EX-104','EX-106'])assert.equal(agents.find(a=>a.config.packageId===id).mode,'running',id);
  assert.equal(agents.find(a=>a.config.packageId==='EX-102').reason,'DEPENDENCIES');
  assert.equal(agents.find(a=>a.config.packageId==='EX-103').state,'WAITING');
  assert.match(agents.find(a=>a.config.packageId==='EX-104').reason,/^GH_ERROR:/);
  assert.equal(agents.find(a=>a.config.packageId==='EX-106').reason,'GH_UNKNOWN');
  assert.equal(agents.find(a=>a.config.packageId==='EX-105').mode,'stopped');
  assert.equal(result.results.find(r=>r.packageId==='EX-105').reason,'ISSUE_CLOSED');
  assert.equal(result.results.find(r=>r.packageId==='EX-107').reason,'TERMINAL');
  assert.ok(agents.every(a=>a.cycles===0&&a.dispatch===null));
 });
});

test('bulk add honors profile autoStart off, global off and individual add remains stopped',async()=>{
 await withBulkFixture(async ({p,scan,add,baseTabs})=>{
  await rpc('profileSave',{profile:{...p,autoStart:false}});
  const r1=await add((await scan()).slice(0,1));
  assert.equal(r1.started,0);assert.equal(r1.results[0].reason,'BULK_AUTOSTART_OFF');
  await rpc('profileSave',{profile:p});
  await rpc('settings',{automationEnabled:false});
  const r2=await add((await scan()).filter(r=>r.packageId==='EX-102'));
  assert.equal(r2.started,0);assert.equal(r2.results[0].reason,'BULK_GLOBAL_OFF');
  const r3=(await scan()).find(r=>r.packageId==='EX-103');
  await rpc('settings',{automationEnabled:true});
  await rpc('add',{tabId:baseTabs[2].id,config:r3.config});
  assert.equal(store.watchdog.agents.find(a=>a.tabId===baseTabs[2].id).mode,'stopped');
  assert.ok(store.watchdog.agents.every(a=>a.mode==='stopped'));
 });
});

test('bulk add rechecks current identity and all duplicate conversations after scan and GitHub reads',async()=>{
 await withBulkFixture(async ({scan,add,baseTabs,control})=>{
  const rs=await scan();
  baseTabs[0].url='https://chatgpt.com/g/g-p-bulkfixture/c/different';
  tabs.push({...baseTabs[1],id:7990,url:'https://chatgpt.com/g/g-p-bulkfixture/c/duplicate'});
  control.mutate=id=>{if(id===103)baseTabs[2].title='Fixture EX-107';};
  const r=await add(rs.slice(0,3));
  assert.equal(r.count,0);assert.equal(r.skipped,3);
  assert.deepEqual(r.results.map(x=>x.reason),['BULK_STALE_TAB','PACKAGE_DUPLICATE','BULK_STALE_TAB']);
  assert.equal(store.watchdog.agents.length,0);
 });
});

test('bulk add after successful scan starts monitoring if the fresh queue read fails, but never uses old readiness',async()=>{
 await withBulkFixture(async ({scan,add,control})=>{
  const rs=await scan();
  control.queueUnavailable=true;
  const r=await add(rs.slice(0,1));
  assert.equal(r.started,1);
  const a=store.watchdog.agents[0];
  assert.equal(a.mode,'running');assert.equal(a.state,'WAITING');assert.equal(a.githubState.kind,'unknown');
  assert.equal(a.lastGithubSuccess,null);assert.equal(a.config.github.issue,'101');assert.equal(a.dispatch,null);
  assert.match(a.reason,/^GH_ERROR:/);
 });
});

test('bulk add cannot use prior queue metadata when saved configuration changed',async()=>{
 await withBulkFixture(async ({p,scan,add,control})=>{
  const rs=await scan();
  await rpc('profileSave',{profile:{...p,github:{...p.github,path:'different.json'}}});
  control.queueUnavailable=true;
  const r=await add(rs.slice(0,1));
  assert.equal(r.count,0);assert.equal(r.results[0].reason,'PROFILE_READ_FAILED');
 });
});

test('bulk add fallback respects a changed issue or role field mapping',async()=>{
 await withBulkFixture(async ({p,scan,add,control})=>{
  const rs=await scan();
  await rpc('profileSave',{profile:{...p,issueField:'different.issue'}});
  control.queueUnavailable=true;
  const r=await add(rs.slice(0,1));
  assert.equal(r.count,0);assert.equal(r.results[0].reason,'PROFILE_READ_FAILED');
 });
});

test('bulk-started waiting and failed-check agents do not dispatch in the next ordinary check',async()=>{
 await withBulkFixture(async ({scan,add})=>{
  const rs=(await scan()).filter(r=>['EX-102','EX-104'].includes(r.packageId));
  tabs.splice(0,tabs.length,...tabs.filter(t=>rs.some(r=>r.tabId===t.id)));
  for(const r of rs)probes.set(r.tabId,{kind:'idle',signalId:'bulk-fixture-signal-'+r.tabId});
  try{
   assert.equal((await add(rs)).started,2);
   await rpc('check');
   const a=store.watchdog.agents;
   assert.ok(a.every(x=>x.mode==='running'&&x.state==='WAITING'&&x.cycles===0&&x.dispatch===null));
   assert.equal(a.find(x=>x.config.packageId==='EX-102').reason,'DEPENDENCIES');
   assert.match(a.find(x=>x.config.packageId==='EX-104').reason,/^GH_ERROR:/);
  }finally{for(const r of rs)probes.delete(r.tabId);}
 });
});

test('general profile explicitly selects ordinary conversations without GitHub or automatic dispatch',async()=>{
 const oldStore=store,oldTabs=copy(tabs),oldFetch=globalThis.fetch,oldPermission=discoveryPermission;
 const fixture=[{id:8201,title:'Fictional brainstorming',url:'https://chatgpt.com/c/fictional-general-a',status:'complete'},
  {id:8202,title:'Another ordinary topic',url:'https://chatgpt.com/c/fictional-general-b',status:'complete'},
  {id:8203,title:'Unselected discussion',url:'https://chatgpt.com/c/fictional-general-c',status:'complete'},
  {id:8204,title:'Duplicate tab',url:'https://chatgpt.com/c/fictional-general-a',status:'complete'}];
 const p=profile({id:'local-general',kind:'general',name:'General fixture',defaults:{prompt:'Review manually',interval:60,delay:0}});
 store={watchdog:{agents:[],history:[],language:'en',theme:'system',token:'',profiles:[],automationEnabled:false}};
 tabs.splice(0,tabs.length,...fixture);discoveryPermission=false;
 let reads=0;globalThis.fetch=async()=>{reads++;throw Error('Network forbidden in general fixture');};
 const previous=submitted.length;
 try{
  await rpc('profileSave',{profile:p});
  await rpc('check');assert.equal(store.watchdog.agents.length,0);
  const scan=()=>rpc('discover',{profileId:p.id});
  const add=rs=>rpc('bulkAdd',{profileId:p.id,tabIds:rs.map(r=>r.tabId),selections:rs});
  const rows=await scan();
  assert.equal(rows.length,4);assert.equal(rows[3].reason,'CONVERSATION_DUPLICATE');
  assert.equal((await add([rows[0],rows[1]])).count,2);
  assert.equal(store.watchdog.agents.length,2);
  assert.ok(store.watchdog.agents.every(a=>a.mode==='stopped'&&a.config.packageId===''&&!a.config.github.enabled&&!a.config.autoContinue&&a.config.interval===60));
  assert.equal((await add([rows[3]])).results[0].reason,'CONVERSATION_DUPLICATE');
  const a=store.watchdog.agents[0];
  probes.set(a.tabId,{kind:'busy'});await rpc('action',{id:a.id,action:'start'});await rpc('check');
  assert.equal(stateOf(a).state,'GENERATING');
  probes.set(a.tabId,{kind:'idle',signalId:'fictional-marker',count:1});await rpc('check');
  assert.equal(stateOf(a).state,'READY');assert.equal(stateOf(a).reason,'REVIEW_REQUIRED');
  assert.ok(notifications.some(n=>n.id==='aw-'+a.id&&n.message==='READY · REVIEW_REQUIRED'));
  assert.equal((await rpc('prepare',{id:a.id})).prompt,'Review manually');
  assert.equal(stateOf(a).state,'REVIEW');
  await rpc('action',{id:a.id,action:'cancel'});
  await rpc('action',{id:a.id,action:'pause'});await rpc('check');assert.equal(stateOf(a).mode,'paused');
  await rpc('action',{id:a.id,action:'resume'});await rpc('action',{id:a.id,action:'stop'});await rpc('check');
  assert.equal(stateOf(a).mode,'stopped');assert.equal(store.watchdog.agents.length,2);
  const saved=await rpc('configurationExport');assert.equal(saved.profiles[0].kind,'general');
  assert.equal(reads,0);assert.equal(submitted.length,previous);
  assert.ok(store.watchdog.agents.every(a=>!a.dispatch));
 }finally{store=oldStore;tabs.splice(0,tabs.length,...oldTabs);globalThis.fetch=oldFetch;discoveryPermission=oldPermission;for(const t of fixture)probes.delete(t.id);}
});

test('general selection revalidates scan identity and saved settings without reading GitHub',async()=>{
 const oldStore=store,oldTabs=copy(tabs),oldFetch=globalThis.fetch;
 const p=profile({id:'local-stale',kind:'general',name:'General stale fixture'});
 const fixture=[{id:8301,title:'Fictional topic A',url:'https://chatgpt.com/c/fixture-general-a',status:'complete'},
  {id:8302,title:'Fictional topic B',url:'https://chatgpt.com/c/fixture-general-b',status:'complete'}];
 store={watchdog:{agents:[],history:[],language:'en',theme:'system',profiles:[p],automationEnabled:true}};
 tabs.splice(0,tabs.length,...fixture);let reads=0;globalThis.fetch=async()=>{reads++;throw Error('unexpected network');};
 try{
  const scan=()=>rpc('discover',{profileId:p.id});
  const add=rs=>rpc('bulkAdd',{profileId:p.id,tabIds:rs.map(r=>r.tabId),selections:rs});
  let rows=await scan();
  fixture[0].url='https://chatgpt.com/c/navigated';fixture[1].discarded=true;
  assert.equal((await add(rows)).skipped,2);
  fixture[1].discarded=false;rows=await scan();
  await rpc('profileSave',{profile:{...p,defaults:{...p.defaults,prompt:'Changed setting'}}});
  assert.equal((await add(rows)).skipped,2);
  assert.equal(store.watchdog.agents.length,0);assert.equal(reads,0);
 }finally{store=oldStore;tabs.splice(0,tabs.length,...oldTabs);globalThis.fetch=oldFetch;}
});

test('draft pause is checked by the alarm without rearming execution or changing counters or history',async()=>{
 const oldStore=store,oldTabs=copy(tabs),oldFetch=globalThis.fetch;
 store={watchdog:{agents:[],history:[],language:'en',theme:'system',profiles:[],automationEnabled:false}};
 tabs.splice(0,tabs.length);
 const a=fixtureAgent(8401,{status:'ACTIVE'});let reads=0;
 globalThis.fetch=async()=>{reads++;return {ok:true,json:async()=>({state:'open',labels:[{name:'ACTIVE'}]})};};
 const sends=submitted.length;
 const row=async()=>(await rpc('list')).agents.find(x=>x.id===a.id);
 const alarm=async()=>{alarmListener({name:'watchdog-tick'});return row();};
 try{
  probes.set(a.tabId,{kind:'blocked',reason:'DRAFT_PRESENT'});
  await rpc('check');assert.equal((await row()).draftObservationLabel,'DRAFT_PRESENT');
  const before=copy(stateOf(a)),history=copy(store.watchdog.history),initialReads=reads,requests=draftRequests.length;
  assert.equal(before.mode,'paused');assert.equal(before.reason,'DRAFT_PRESENT');
  probes.set(a.tabId,{kind:'idle',draftAbsent:true,signalId:'unread-marker'});
  assert.equal((await alarm()).draftObservationLabel,'DRAFT_PRESENT');assert.equal(draftRequests.length,requests);
  stateOf(a).diagnostics.draftObservation.checkedAt=Date.now()-60000;
  assert.equal((await alarm()).draftObservationLabel,'DRAFT_OBSERVATION_CLEARED');
  assert.equal(draftRequests.length,requests+1);
  assert.deepEqual({...stateOf(a),diagnostics:undefined},{...before,diagnostics:undefined});
  assert.deepEqual(store.watchdog.history,history);assert.equal(reads,initialReads);assert.equal(submitted.length,sends);
  for(const [probe,label] of [[{kind:'unknown'},'DRAFT_OBSERVATION_UNVERIFIED'],[{kind:'blocked',reason:'DRAFT_PRESENT'},'DRAFT_PRESENT'],[{kind:'busy',draftAbsent:true},'DRAFT_OBSERVATION_CLEARED']]){
   probes.set(a.tabId,probe);await rpc('check');assert.equal((await row()).draftObservationLabel,label);
   assert.equal(stateOf(a).reason,'DRAFT_PRESENT');
  }
  tabs[0].discarded=true;await rpc('check');assert.equal((await row()).draftObservationLabel,'DRAFT_OBSERVATION_UNVERIFIED');tabs[0].discarded=false;
  probes.set(a.tabId,{kind:'blocked',reason:'UI_ALERT'});await rpc('check');
  assert.equal(stateOf(a).reason,'UI_ALERT');assert.equal((await row()).draftObservationLabel,null);
  probes.set(a.tabId,{kind:'idle',draftAbsent:true});await rpc('check');assert.equal(stateOf(a).reason,'UI_ALERT');
  await rpc('action',{id:a.id,action:'resume'});assert.equal(stateOf(a).mode,'running');assert.equal((await row()).draftObservationLabel,null);
  await rpc('action',{id:a.id,action:'pause'});const n=draftRequests.length;await rpc('check');assert.equal(draftRequests.length,n);
  await rpc('action',{id:a.id,action:'stop'});await rpc('check');assert.equal(draftRequests.length,n);
  assert.equal(submitted.length,sends);assert.equal(reads,initialReads);
 }finally{store=oldStore;tabs.splice(0,tabs.length,...oldTabs);globalThis.fetch=oldFetch;probes.delete(a.tabId);issueOverrides.delete(a.tabId);}
});

test('artifact diagnostics never alter existing execution eligibility and discard stale observations',async()=>{
 const oldStore=store,oldTabs=copy(tabs),oldFetch=globalThis.fetch;
 store={watchdog:{agents:[],history:[],language:'en',theme:'system',profiles:[],automationEnabled:true}};
 tabs.splice(0,tabs.length);
 const a=fixtureAgent(8402,{status:'ACTIVE'});globalThis.fetch=async()=>({ok:true,json:async()=>({state:'open',labels:[{name:'ACTIVE'}]})});
 const sends=submitted.length;
 const row=async()=>(await rpc('list')).agents.find(x=>x.id===a.id);
 try{
  for(const [probe,reason,labels] of [
   [{kind:'idle',signalReason:'SIGNAL_RESPONSE_BODY_MISSING',responseObservation:{body:'missing',artifact:'observed',filename:'not retained'}},'SIGNAL_RESPONSE_BODY_MISSING',['RESPONSE_ARTIFACT_OBSERVED','RESPONSE_BODY_UNVERIFIED','RESPONSE_REVIEW_REQUIRED']],
   [{kind:'idle',signalReason:'SIGNAL_MISSING',responseObservation:{body:'observed',artifact:'observed'}},'SIGNAL_MISSING',['RESPONSE_ARTIFACT_OBSERVED','RESPONSE_REVIEW_REQUIRED']],
   [{kind:'idle',signalReason:'SIGNAL_MISSING',responseObservation:{body:'observed',artifact:'not-observed'}},'SIGNAL_MISSING',[]],
   [{kind:'unknown',reason:'PROBE_FAILED'},'PROBE_FAILED',['RESPONSE_OBSERVATION_UNKNOWN','RESPONSE_REVIEW_REQUIRED']],
  ]){
   probes.set(a.tabId,probe);await rpc('check');const b=await row();
   assert.equal(b.reason,reason);assert.deepEqual(b.responseDiagnosticLabels,labels);
   assert.equal(b.mode,'running');assert.equal(b.cycles,3);assert.equal(b.dispatch,null);
   assert.equal(submitted.length,sends);assert.ok(!JSON.stringify(b.diagnostics).includes('not retained'));
  }
  probes.set(a.tabId,{kind:'idle',signalReason:'SIGNAL_MISSING',responseObservation:{body:'observed',artifact:'observed'}});
  await rpc('check');tabs[0].discarded=true;await rpc('check');const unavailable=await row();
  assert.equal(unavailable.state,'MISSING');assert.deepEqual(unavailable.responseDiagnosticLabels,['RESPONSE_OBSERVATION_UNKNOWN','RESPONSE_REVIEW_REQUIRED']);
  assert.equal(submitted.length,sends);
 }finally{store=oldStore;tabs.splice(0,tabs.length,...oldTabs);globalThis.fetch=oldFetch;probes.delete(a.tabId);issueOverrides.delete(a.tabId);}
});

test('temporary draft recovery uses the ordinary monitoring checks on the next alarm',async()=>{
 const oldStore=store,oldTabs=copy(tabs),oldFetch=globalThis.fetch;
 store={watchdog:{agents:[],history:[],language:'en',theme:'system',profiles:[],automationEnabled:true}};
 tabs.splice(0,tabs.length);
 const a=fixtureAgent(8403,{status:'ACTIVE'});let gh='ACTIVE',reads=0;
 globalThis.fetch=async()=>{reads++;return {ok:true,json:async()=>({state:'open',labels:[{name:gh}]})};};
 const sends=submitted.length;
 const row=async()=>(await rpc('list')).agents.find(x=>x.id===a.id);
 const alarm=async()=>{alarmListener({name:'watchdog-tick'});return row();};
 try{
  probes.set(a.tabId,{kind:'blocked',reason:'DRAFT_PRESENT'});await rpc('check');
  assert.equal(stateOf(a).reason,'DRAFT_PRESENT');assert.equal(stateOf(a).cycles,3);
  const old=copy(stateOf(a)),history=copy(store.watchdog.history),r=reads;
  for(const probe of [{kind:'unknown'},{kind:'idle'},{kind:'busy',draftAbsent:true},{kind:'unknown',reason:'TAB_CHANGED'}]){
   probes.set(a.tabId,probe);await rpc('check');assert.equal(stateOf(a).mode,'paused');
   assert.equal(stateOf(a).reason,'DRAFT_PRESENT');assert.equal(submitted.length,sends);
  }
  tabs[0].discarded=true;probes.set(a.tabId,{kind:'idle',draftAbsent:true});await rpc('check');assert.equal(stateOf(a).mode,'paused');tabs[0].discarded=false;
  await rpc('settings',{automationEnabled:false});await rpc('check');assert.equal(stateOf(a).mode,'paused');
  await rpc('settings',{automationEnabled:true});
  stateOf(a).diagnostics.draftObservation.checkedAt=Date.now()-60000;
  assert.equal((await alarm()).reason,'DRAFT_RECOVERED');assert.equal(stateOf(a).state,'CHECKING');
  assert.equal(reads,r);assert.equal(submitted.length,sends);assert.equal(stateOf(a).cycles,old.cycles);assert.deepEqual(stateOf(a).consumedSignals,old.consumedSignals);
  assert.ok(store.watchdog.history.length>=history.length);
  // A fresh GitHub check and normal signal evaluation are necessary.
  gh='WAITING';probes.set(a.tabId,{kind:'idle',signalId:'fresh-artifact-fixture'});
  await alarm();assert.equal(stateOf(a).state,'WAITING');assert.equal(submitted.length,sends);assert.ok(reads>r);
  gh='ACTIVE';probes.set(a.tabId,{kind:'busy'});await rpc('check');assert.equal(stateOf(a).state,'GENERATING');assert.equal(submitted.length,sends);
  probes.set(a.tabId,{kind:'idle',signalReason:'SIGNAL_MISSING'});await rpc('check');assert.equal(submitted.length,sends);
  probes.set(a.tabId,{kind:'idle',signalId:'fresh-artifact-fixture'});await rpc('check');
  assert.equal(submitted.length,sends+1);assert.equal(stateOf(a).cycles,old.cycles+1);
  await rpc('check');assert.equal(submitted.length,sends+1);
 }finally{store=oldStore;tabs.splice(0,tabs.length,...oldTabs);globalThis.fetch=oldFetch;probes.delete(a.tabId);issueOverrides.delete(a.tabId);}
});

test('manual Pause, bulk Pause, Stop, alert and uncertain-send prevent draft recovery',async()=>{
 const oldStore=store,oldTabs=copy(tabs),oldFetch=globalThis.fetch;
 store={watchdog:{agents:[],history:[],language:'en',theme:'system',profiles:[],automationEnabled:true}};
 tabs.splice(0,tabs.length);
 globalThis.fetch=async()=>({ok:true,json:async()=>({state:'open',labels:[{name:'ACTIVE'}]})});
 const sends=submitted.length;
 try{
  for(const [id,action,reason] of [[8410,'pause','USER'],[8411,'all-pause','USER'],[8412,'stop','USER'],[8413,'alert','UI_ALERT'],[8414,'uncertain','SEND_UNCERTAIN_RESTART']]){
   const a=fixtureAgent(id,{status:'ACTIVE'});
   probes.set(id,{kind:'blocked',reason:'DRAFT_PRESENT'});await rpc('check');assert.equal(stateOf(a).reason,'DRAFT_PRESENT');
   if(action==='all-pause')await rpc('all',{action:'pause'});
   else if(action==='alert'){probes.set(id,{kind:'blocked',reason:'UI_ALERT'});await rpc('check');}
   else if(action==='uncertain'){Object.assign(stateOf(a),{reason});}
   else await rpc('action',{id:a.id,action});
   probes.set(id,{kind:'idle',draftAbsent:true,signalId:'later-'+id});
   await rpc('check');assert.equal(stateOf(a).reason,reason);assert.notEqual(stateOf(a).mode,'running');
   assert.equal(submitted.length,sends);
  }
 }finally{store=oldStore;tabs.splice(0,tabs.length,...oldTabs);globalThis.fetch=oldFetch;for(let i=8410;i<=8414;i++){probes.delete(i);issueOverrides.delete(i);}}
});

test('tab events archive and restore the same record without monitoring or submission',async()=>{
 const oldStore=store,oldTabs=copy(tabs);store={watchdog:{agents:[],history:[],language:'en',theme:'system',profiles:[],automationEnabled:false}};tabs.splice(0,tabs.length);
 const a=fixtureAgent(8501,{status:'WAITING'}),initial=copy(stateOf(a)),sent=submitted.length;
 try{
  tabs[0].discarded=true;updatedListener(a.tabId,{discarded:true});await rpc('list');assert.equal(stateOf(a).archivedAt,undefined);
  tabs[0].discarded=false;tabs.push({...tabs[0],id:8502});tabs.shift();removedListener(8501);await rpc('list');assert.equal(stateOf(a).archivedAt,undefined);
  tabs.splice(0,tabs.length);failTabQuery=true;removedListener(8502);await assert.rejects(rpc('list'),/inventory unavailable/);assert.equal(stateOf(a).archivedAt,undefined);
  failTabQuery=false;await rpc('check');assert.equal(stateOf(a).archiveOrigin,'availability');assert.equal(stateOf(a).cycles,initial.cycles);
  const archived=copy(stateOf(a));await rpc('check');assert.deepEqual(stateOf(a),archived);
  // Simulate persistence across reload: load() reads a fresh JSON-cloned record.
  store.watchdog=JSON.parse(JSON.stringify(store.watchdog));
  tabs.push({id:8503,url:a.url,status:'complete'});createdListener(tabs[0]);await rpc('list');
  const b=stateOf(a);assert.equal(b.archivedAt,undefined);assert.equal(b.tabId,8503);assert.equal(b.id,a.id);assert.equal(b.mode,'running');assert.equal(b.state,'CHECKING');assert.deepEqual(b.config,initial.config);assert.equal(b.cycles,initial.cycles);assert.equal(b.lastSent,initial.lastSent);
  assert.equal(store.watchdog.agents.length,1);assert.equal(submitted.length,sent);assert.equal(store.watchdog.automationEnabled,false);
  assert.deepEqual(store.watchdog.history.map(h=>h.event),['RESTORED','ARCHIVED']);
  tabs.splice(0,tabs.length);removedListener(8503);await rpc('list');assert.equal(stateOf(a).archiveOrigin,'availability');
  await rpc('all',{action:'stop'});tabs.push({id:8504,url:a.url,status:'complete'});createdListener(tabs[0]);await rpc('list');
  assert.equal(stateOf(a).mode,'stopped');assert.equal(stateOf(a).reason,'USER');assert.equal(stateOf(a).cycles,initial.cycles);
  assert.equal(submitted.length,sent);
 }finally{failTabQuery=false;store=oldStore;tabs.splice(0,tabs.length,...oldTabs);probes.delete(a.tabId);issueOverrides.delete(a.tabId);}
});


test('explicit individual or bulk Pause cancels archived temporary draft recovery',async()=>{
 const oldStore=store,oldTabs=copy(tabs);store={watchdog:{agents:[],history:[],language:'en',theme:'system',profiles:[],automationEnabled:true}};tabs.splice(0,tabs.length);
 const sent=submitted.length;
 try{
  for(const [id,action] of [[8510,'pause'],[8511,'all-pause'],[8512,'none']]){
   const a=fixtureAgent(id,{status:'ACTIVE'});
   probes.set(id,{kind:'blocked',reason:'DRAFT_PRESENT'});await rpc('check');
   assert.equal(stateOf(a).reason,'DRAFT_PRESENT');
   tabs.splice(tabs.findIndex(t=>t.id===id),1);removedListener(id);await rpc('list');
   assert.equal(stateOf(a).archiveOrigin,'availability');assert.equal(stateOf(a).mode,'paused');
   if(action==='pause')await rpc('action',{id:a.id,action:'pause'});
   if(action==='all-pause')await rpc('all',{action:'pause'});
   assert.equal(stateOf(a).reason,action==='none'?'DRAFT_PRESENT':'USER');
   const newId=id+100;
   tabs.push({id:newId,url:a.url,status:'complete'});probes.set(newId,{kind:'idle',draftAbsent:true,signalReason:'SIGNAL_MISSING'});
   createdListener(tabs.at(-1));await rpc('list');await rpc('check');
   const b=stateOf(a);assert.equal(b.archivedAt,undefined);assert.equal(b.tabId,newId);assert.equal(b.cycles,3);
   assert.equal(b.mode,action==='none'?'running':'paused');assert.equal(b.reason,action==='none'?'DRAFT_RECOVERED':'USER');
   assert.equal(submitted.length,sent);
  }
 }finally{store=oldStore;tabs.splice(0,tabs.length,...oldTabs);for(let id=8510;id<=8512;id++){probes.delete(id);probes.delete(id+100);issueOverrides.delete(id);}}
});

test('one-time persisted delay migration preserves archived records, profiles, and later edits after worker restart',async()=>{
 const oldStore=store,oldTabs=copy(tabs);
 const beforeSends=submitted.length;
 const project=profile({...PROFILE_TEMPLATE,id:'delay-project',defaults:{...PROFILE_TEMPLATE.defaults,delay:10}});
 const general=profile({kind:'general',id:'delay-general',name:'General fixture',defaults:{delay:10}});
 const custom=profile({...general,id:'delay-custom',defaults:{...general.defaults,delay:23}});
 const zero=profile({...general,id:'delay-zero',defaults:{...general.defaults,delay:0}});
 const entries=[10,10,10,0,23].map((delay,i)=>({...newAgent('https://chatgpt.com/c/delay-fixture-'+i,9500+i,{delay,autoContinue:true},100),cycles:i+2,lastSent:123,consumedSignals:['past-'+i],diagnostics:{observedCount:4}}));
 Object.assign(entries[0],{mode:'running',state:'COOLDOWN',readySince:500,readySignal:'next'});
 Object.assign(entries[1],{archivedAt:600,archiveOrigin:'manual',reason:'ARCHIVED'});
 Object.assign(entries[2],{archivedAt:700,archiveOrigin:'availability',mode:'paused',state:'PAUSED',reason:'DRAFT_PRESENT'});
 const history=[{at:50,agent:'Fixture',packageId:'EX-001',event:'ADDED'}];
 const old={agents:entries,profiles:[project,general,custom,zero],history,token:'fixture-token',language:'en',theme:'dark',automationEnabled:false,registrationExcluded:['fixture'],inventoryPortableSnapshot:[],inventoryLiveBaseline:[],cloudSyncBases:[{accountId:'fictional',envelope:{fixture:true}}]};
 const expected=copy(old);for(const a of expected.agents)if(a.config.delay===10)a.config.delay=0;for(const p of expected.profiles)if(p.defaults.delay===10)p.defaults.delay=0;
 store={watchdog:copy(old)};tabs.splice(0,tabs.length,...entries.map(a=>({id:a.tabId,url:a.url,title:'Fixture',status:'complete'})));
 try{
  await rpc('list');
  assert.equal(store.watchdog.defaultDelayMigrated,true);
  for(const key of Object.keys(expected))assert.deepEqual(store.watchdog[key],expected[key],key);
  assert.equal(submitted.length,beforeSends);
  // Both edits are legitimate after the migration, even if they select the old default.
  const a=store.watchdog.agents[0],p=store.watchdog.profiles[0];
  await rpc('edit',{id:a.id,config:{...a.config,delay:10}});
  await rpc('profileSave',{profile:{...p,defaults:{...p.defaults,delay:10}}});
  // A restored portable configuration must retain an explicitly stored delay.
  const configuration=await rpc('configurationExport');
  assert.equal(Object.hasOwn(configuration,'defaultDelayMigrated'),false);
  configuration.profiles.find(p=>p.id==='delay-general').defaults.delay=10;
  const preview=await rpc('configurationPreview',{configuration});
  await rpc('configurationImport',{configuration,revision:preview.revision});
  // Reload the service worker module in a fresh module instance using the same persisted mock storage.
  store=copy(store);
  await import('../worker.js?delay-migration-restart');
  await rpc('list');
  assert.equal(store.watchdog.defaultDelayMigrated,true);
  assert.equal(store.watchdog.agents[0].config.delay,10);
  assert.equal(store.watchdog.profiles.find(p=>p.id==='delay-project').defaults.delay,10);
  assert.equal(store.watchdog.profiles.find(p=>p.id==='delay-general').defaults.delay,10);
  assert.equal(store.watchdog.agents[1].config.delay,0);
  assert.equal(store.watchdog.agents[2].config.delay,0);
  assert.equal(store.watchdog.profiles.find(p=>p.id==='delay-custom').defaults.delay,23);
  assert.equal(submitted.length,beforeSends);
 }finally{store=oldStore;tabs.splice(0,tabs.length,...oldTabs);}
});
