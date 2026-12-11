import {TEST_PROFILE as PROFILE_TEMPLATE} from './fixture-profile.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {profile} from '../profiles.js';
import {chatKey,newAgent,transition} from '../core.js';
import {registrationCandidates,registerNewAgents,visiblePendingDiscovery} from '../registration.js';
import {githubClient} from '../github.js';
const qm=profile({...PROFILE_TEMPLATE,autoRegister:true,autoStart:true});
const mm=profile({...qm,id:'mm',name:'Example Beta',project:'g-p-mm',pattern:'\\bQA-\\d{3}\\b',github:{...qm.github,repo:'fixture/mm',map:{...qm.github.map,stop:[...qm.github.map.stop,'VERIFIED']}}});
const tab=(n,title,p=qm,more={})=>({id:n,title,url:`https://chatgpt.com/g/${p.project}-${p.id}/c/chat-${n}`,status:'complete',...more});
const row=(id,status='ACTIVE',issue=1)=>({id,role:'A03',issue,status,dependencies:[]});
const a=tab(1,'Prevezmi EX-085'),b=tab(2,'Prevzatie QA-004',mm);
const st=(profiles=[qm,mm],agents=[])=>({profiles,agents,history:[],registrationExcluded:[]});
function fixture(s,tabs,docs,options={}){
 const calls=[];const get=githubClient('fixture',async(url,opt)=>{
  assert.equal(opt.method,'GET');calls.push(url);
  const isMM=url.includes('/fixture/mm/');
  if(url.includes('/contents/')){if(options.error&&isMM)return {ok:false,status:403};return {ok:true,json:async()=>({type:'file',encoding:'base64',content:Buffer.from(JSON.stringify(isMM?docs.mm:docs.qm)).toString('base64')})};}
  if(url.includes('/issues/'))return {ok:true,json:async()=>({state:options.closed?'closed':'open'})};
  throw Error('Unexpected request');
 });
 return {calls,run:()=>registerNewAgents(s,tabs,get,{readTabs:async()=>options.latest??tabs,log:(s,a,event)=>s.history.push({id:a?.config.packageId,event}),now:1234})};
}
const docs={qm:{tasks:[row('EX-085')]},mm:{tasks:[row('QA-004','READY',6)]}};
test('existing profiles and new profiles opt in explicitly; autoStart cannot imply autoRegister',()=>{
 const p=profile({...PROFILE_TEMPLATE,autoRegister:undefined,autoStart:true});assert.equal(p.autoRegister,false);assert.equal(p.autoStart,false);
 assert.throws(()=>profile({...qm,project:''}),/Project ID required/);
});
test('QM and MM project scope, generic title, and ambiguous title',()=>{
 const list=registrationCandidates([a,b,tab(3,'ChatGPT'),tab(4,'EX-001 EX-002'),tab(5,'QA-004'),tab(6,'EX-085',qm,{url:'https://chatgpt.com/c/other'})],[],[qm,mm]);
 assert.deepEqual(list.map(c=>c.packageId),['EX-085','QA-004']);
});
test('two tabs of one conversation collapse; two distinct conversations with same package are not chosen',()=>{
 assert.equal(registrationCandidates([a,{...a,id:9}],[],[qm]).length,1);
 assert.equal(registrationCandidates([a,tab(3,'EX-085')],[],[qm]).length,0);
 assert.equal(registrationCandidates([a,tab(3,'EX-085',qm,{status:'loading'})],[],[qm]).length,0);
});
test('overlapping enabled profiles do not choose one arbitrarily',()=>{
 assert.equal(registrationCandidates([a],[],[qm,{...qm,id:'another'}]).length,0);
});
test('manually stopped and paused agents remain registered, no automatic replacement',()=>{
 const agent=newAgent(a.url,a.id,{packageId:'EX-085',github:{...qm.github}});
 for(const x of [agent,transition(agent,'start'),transition(agent,'pause')])assert.equal(registrationCandidates([a,tab(3,'EX-085')],[x],[qm]).length,0);
});
test('manual removal persists by conversation identity; a distinct replacement can be considered',()=>{
 assert.equal(registrationCandidates([a],[],[qm],[chatKey(a.url)]).length,0);
 assert.equal(registrationCandidates([a,tab(3,'EX-085')],[],[qm],[chatKey(a.url)]).length,1);
});
test('two project agents automatically registered and started only with positive GitHub checks',async()=>{
 const s=st();const f=fixture(s,[a,b],docs);assert.equal(await f.run(),2);
 assert.deepEqual(s.agents.map(x=>[x.config.packageId,x.mode,x.state,x.cycles,x.config.autoContinue]),[['EX-085','running','CHECKING',0,true],['QA-004','running','CHECKING',0,true]]);
 assert.equal(s.agents[1].config.github.issue,'6');assert.equal(f.calls.length,4);assert.equal(s.history[0].event,'AUTO_REGISTERED_STARTED');
 assert.equal(await f.run(),0);assert.equal(f.calls.length,4);
});
test('autoRegister only: registered stopped, manual prompt mode preserved',async()=>{
 const p={...qm,autoStart:false,defaults:{...qm.defaults,autoContinue:false}};const s=st([p]);
 assert.equal(await fixture(s,[a],docs).run(),1);assert.equal(s.agents[0].mode,'stopped');assert.equal(s.agents[0].config.autoContinue,false);
});
test('WAITING with autoStart is deferred and later READY registers',async()=>{
 const s=st([qm]);const waiting={...docs,qm:{tasks:[row('EX-085','WAITING')]}};
 assert.equal(await fixture(s,[a],waiting).run(),0);assert.equal(s.agents.length,0);
 assert.equal(await fixture(s,[a],docs).run(),1);
});
test('WAITING without autoStart registers stopped; no surprise start on READY',async()=>{
 const s=st([{...qm,autoStart:false}]);const waiting={...docs,qm:{tasks:[row('EX-085','WAITING')]}};
 assert.equal(await fixture(s,[a],waiting).run(),1);assert.equal(s.agents[0].mode,'stopped');assert.equal(await fixture(s,[a],docs).run(),0);assert.equal(s.agents[0].mode,'stopped');
});
test('REVIEW, DONE, VERIFIED, unknown and absent packages never auto-register',async()=>{
 for(const status of ['REVIEW','DONE','BLOCKED','CANCELLED','INTEGRATED','NOT_A_STATE',null]){const s=st([qm]);assert.equal(await fixture(s,[a],{...docs,qm:{tasks:status?[row('EX-085',status)]:[]}}).run(),0);}
 assert.equal(await fixture(st([mm]),[b],{...docs,mm:{tasks:[row('QA-004','VERIFIED')]}}).run(),0);
});
test('closed issue overrides READY in queue',async()=>{const s=st();assert.equal(await fixture(s,[a,b],docs,{closed:true}).run(),0);});
test('GitHub error isolates one project; repeated error is not logged again; recovery works',async()=>{
 const s=st();assert.equal(await fixture(s,[a,b],docs,{error:true}).run(),1);assert.equal(s.agents[0].config.packageId,'EX-085');assert.equal(s.registrationErrors.mm,'PROFILE_READ_FAILED');
 await fixture(s,[a,b],docs,{error:true}).run();assert.equal(s.history.filter(x=>x.event.includes('AUTO_DISCOVERY_ERROR')).length,1);
 assert.equal(await fixture(s,[a,b],docs).run(),1);assert.equal(s.registrationErrors.mm,undefined);assert.ok(s.history.some(x=>x.event.includes('AUTO_DISCOVERY_RECOVERED')));
});
test('tab navigation or new duplicate during fetch prevents stale registration',async()=>{
 assert.equal(await fixture(st([qm]),[a],docs,{latest:[tab(1,'EX-085',qm,{url:'https://chatgpt.com/c/else'})]}).run(),0);
 assert.equal(await fixture(st([qm]),[a],docs,{latest:[a,tab(3,'EX-085')]}).run(),0);
});
test('15 separate open conversations can be registered in a single pass',async()=>{
 const list=Array.from({length:15},(_,i)=>tab(i+1,`EX-${String(i+1).padStart(3,'0')}`));const s=st([qm]);
 const d={qm:{tasks:list.map((t,i)=>row(t.title,'ACTIVE',i+1))}};
 assert.equal(await fixture(s,list,d).run(),15);assert.equal(new Set(s.agents.map(a=>a.key)).size,15);
});


test('pending WAITING is visible without registration or additional issue requests',async()=>{
 const s=st([qm]);const waiting={...docs,qm:{tasks:[row('EX-085','WAITING')]}};
 const f=fixture(s,[a],waiting);assert.equal(await f.run(),0);assert.equal(f.calls.length,1);
 assert.equal(s.pendingDiscoveryCheckedAt,1234);assert.deepEqual(visiblePendingDiscovery(s,[a]).map(({packageId,status,reason,title,profileName})=>({packageId,status,reason,title,profileName})),[{packageId:'EX-085',status:'WAITING',reason:'AWAITING_READY_STATUS',title:a.title,profileName:qm.name}]);
 assert.equal(s.agents.length,0);assert.equal(s.history.length,0);
 assert.equal(await fixture(s,[a],docs).run(),1);assert.deepEqual(visiblePendingDiscovery(s,[a]),[]);
});
test('pending rows distinguish terminal, unknown, missing and closed issue states',async()=>{
 for(const [status,reason] of [['REVIEW','TERMINAL'],['INVALID','UNKNOWN_STATUS'],[null,'PACKAGE_NOT_UNIQUE']]){
  const s=st([qm]);assert.equal(await fixture(s,[a],{...docs,qm:{tasks:status?[row('EX-085',status)]:[]}}).run(),0);
  assert.equal(visiblePendingDiscovery(s,[a])[0].reason,reason);
 }
 const s=st([qm]);await fixture(s,[a],docs,{closed:true}).run();assert.equal(visiblePendingDiscovery(s,[a])[0].reason,'ISSUE_CLOSED');assert.equal(s.agents.length,0);
});
test('profile read failure is reported separately from successful registration in another profile',async()=>{
 const s=st();await fixture(s,[a,b],docs,{error:true}).run();const r=visiblePendingDiscovery(s,[a,b]);assert.equal(r.length,1);assert.equal(r[0].packageId,'QA-004');assert.equal(r[0].reason,'PROFILE_READ_FAILED');assert.equal(s.agents.length,1);
 await fixture(s,[a,b],docs).run();assert.deepEqual(visiblePendingDiscovery(s,[a,b]),[]);
});
test('pending visibility reconciles closed tabs, renamed titles, duplicates, exclusions and disabled profiles',async()=>{
 const s=st([qm]);const waiting={...docs,qm:{tasks:[row('EX-085','WAITING')]}};await fixture(s,[a],waiting).run();
 assert.deepEqual(visiblePendingDiscovery(s,[]),[]);
 assert.deepEqual(visiblePendingDiscovery(s,[{...a,title:'EX-086'}]),[]);
 assert.deepEqual(visiblePendingDiscovery(s,[a,tab(3,'EX-085')]),[]);
 assert.deepEqual(visiblePendingDiscovery({...s,registrationExcluded:[chatKey(a.url)]},[a]),[]);
 assert.deepEqual(visiblePendingDiscovery({...s,profiles:[{...qm,autoRegister:false}]},[a]),[]);
 assert.equal(visiblePendingDiscovery(s,[{...a,title:'Renamed EX-085'}])[0].title,'Renamed EX-085');
 await fixture(s,[],waiting).run();assert.deepEqual(s.pendingDiscovery,[]);
});
test('pending row is not retained if conversation navigates during discovery',async()=>{
 const s=st([qm]);await fixture(s,[a],{...docs,qm:{tasks:[row('EX-085','WAITING')]}},{latest:[]}).run();assert.deepEqual(s.pendingDiscovery,[]);
});
