import test from 'node:test';import assert from 'node:assert/strict';import {config,chatKey,newAgent,transition,advance,evaluateGithub,recoverDraftPause,migrateDefaultDelay} from '../core.js';import {endpoints,githubClient,checkGithub} from '../github.js';
const url='https://chatgpt.com/c/abc-123';const mk=(cfg={})=>transition(newAgent(url,1,cfg,1),'start',2);const idle={kind:'idle'},busy={kind:'busy'};const g=config({packageId:'EX-1',github:{enabled:true,repo:'owner/repo',path:'x.json',issue:'1',autoResume:true}}).github;
test('canonical identity including projects',()=>{assert.equal(chatKey('https://chatgpt.com/g/g-p-xyz/c/abc-123?x=1'),url);assert.equal(chatKey('https://evil.example/c/abc-123'),null);assert.equal(chatKey('https://chatgpt.com/'),null)});
test('15 independent conversations',()=>{let as=Array.from({length:15},(_,i)=>transition(newAgent(`https://chatgpt.com/c/id-${i}`,i,{delay:0},1),'start',2));as=as.map((a,i)=>advance(a,i===3?busy:idle,null,10));assert.equal(as.filter(a=>a.state==='READY').length,14);assert.equal(as[3].state,'GENERATING');assert.equal(new Set(as.map(a=>a.id)).size,15)});
test('busy then cooldown then ready',()=>{let a=mk({delay:10});a=advance(a,busy,null,100);assert.equal(a.state,'GENERATING');a=advance(a,idle,null,200);assert.equal(a.state,'COOLDOWN');a=advance(a,idle,null,10199);assert.equal(a.state,'COOLDOWN');assert.equal(advance(a,idle,null,10200).state,'READY')});
test('manual review and cycle limit',()=>{let a=advance(mk({delay:0,maxCycles:1}),idle,null,10);a=transition(a,'prepare',11);assert.throws(()=>transition(a,'prepare',12));a=transition(a,'sent',13);assert.equal(a.cycles,1);assert.equal(a.mode,'stopped');assert.equal(a.reason,'MAX_CYCLES')});
test('blocked UI pauses',()=>{const a=advance(mk(),{kind:'blocked',reason:'UI_ALERT'},null,10);assert.equal(a.mode,'paused')});
test('missing tab and restoration',()=>{let a=advance(mk({delay:0}),{kind:'missing'},null,10);assert.equal(a.state,'MISSING');a=advance(JSON.parse(JSON.stringify(a)),idle,null,20);assert.equal(a.state,'READY')});
test('GitHub terminal wins even while busy',()=>{const a=advance(mk(),busy,{kind:'stop',reason:'GH_STOP'},10);assert.equal(a.mode,'stopped')});
test('GitHub unknown prevents readiness',()=>{assert.equal(advance(mk({delay:0}),idle,{kind:'unknown',reason:'GH_ERROR'},10).state,'WAITING')});
test('status and dependency map',()=>{const doc=[{id:'EX-1',status:'WAITING',dependencies:['EX-0']},{id:'EX-0',status:'ACTIVE'}];assert.equal(evaluateGithub(g,'EX-1',doc,{state:'open'}).kind,'wait');doc[1].status='DONE';assert.equal(evaluateGithub(g,'EX-1',doc,{state:'open'}).kind,'ready');doc[0].status='REVIEW';assert.equal(evaluateGithub(g,'EX-1',doc,{state:'open'}).kind,'stop');assert.equal(evaluateGithub(g,'EX-1',doc,{state:'closed'}).reason,'ISSUE_CLOSED')});
test('unknown and duplicate package',()=>{assert.equal(evaluateGithub(g,'EX-1',[],null).kind,'unknown');assert.equal(evaluateGithub(g,'EX-1',[{id:'EX-1',status:'ACTIVE'},{id:'EX-1',status:'ACTIVE'}],null).kind,'unknown')});
test('issue labels',()=>{const gg={...g,path:''};assert.equal(evaluateGithub(gg,'',null,{state:'open',labels:[{name:'ready'},{name:'blocked'}]}).kind,'stop')});
test('validation',()=>{assert.throws(()=>config({github:{enabled:true,repo:'wrong'}}));assert.throws(()=>config({github:{map:{ready:['X'],wait:['X']}}}));assert.throws(()=>config({github:{enabled:true,repo:'a/b',path:'x.json'}}));assert.equal(config({interval:1}).interval,30)});
test('official GitHub GET and per-tick deduplication',async()=>{const calls=[];const get=githubClient('example',async(url,opts)=>{calls.push({url,opts});return {ok:true,json:async()=>url.includes('/issues/')?{state:'open'}:{type:'file',encoding:'base64',content:btoa(JSON.stringify([{id:'EX-1',status:'ACTIVE'}]))}}});const a=mk({packageId:'EX-1',github:{...g,branch:'feature/a'}});const results=await Promise.all([checkGithub(a,get),checkGithub(a,get)]);assert.equal(results[0].kind,'ready');assert.equal(results[1].kind,'ready');assert.equal(calls.length,2);assert.ok(calls.every(c=>c.opts.method==='GET'&&c.url.startsWith('https://api.github.com/')));assert.ok(endpoints(a.config.github).doc.endsWith('?ref=feature%2Fa'))});
test('GitHub error is not readiness',async()=>{const a=mk({packageId:'EX-1',github:g});const r=await checkGithub(a,githubClient('',async()=>({ok:false,status:429})));assert.equal(r.kind,'unknown');assert.match(r.reason,/429/)});

const mm=config({packageId:'QA-004',github:{enabled:true,repo:'fixture/beta',branch:'main',path:'coordination/QUEUE.json',collection:'tasks',issue:'6',map:{ready:['ACTIVE','READY'],wait:['WAITING'],stop:['BLOCKED','REVIEW','INTEGRATED','VERIFIED','CANCELLED','DONE']},autoResume:false}}).github;
const mmDoc=(status='READY')=>({tasks:[{id:'QA-001',status:'REVIEW'},{id:'QA-003',status:'VERIFIED'},{id:'QA-004',status,dependencies:['QA-001','QA-003']}]});
test('Example Beta explicit READY overrides dependency inference',()=>{assert.deepEqual(evaluateGithub(mm,'QA-004',mmDoc(),{state:'open'}),{kind:'ready',status:'READY',reason:'GH_READY'})});
test('Example Beta explicit ACTIVE overrides dependency inference',()=>{assert.equal(evaluateGithub(mm,'QA-004',mmDoc('ACTIVE'),{state:'open'}).kind,'ready')});
test('Example Beta VERIFIED and REVIEW are terminal with project mapping',()=>{for(const id of ['QA-001','QA-003'])assert.equal(evaluateGithub(mm,id,mmDoc(),{state:'open'}).kind,'stop')});
test('closed issue still overrides explicit coordinator readiness',()=>{assert.equal(evaluateGithub(mm,'QA-004',mmDoc(),{state:'closed'}).reason,'ISSUE_CLOSED')});
test('WAITING with unresolved dependencies still waits',()=>{assert.equal(evaluateGithub(mm,'QA-004',mmDoc('WAITING'),{state:'open'}).kind,'wait');assert.equal(evaluateGithub({...mm,autoResume:true},'QA-004',mmDoc('WAITING'),{state:'open'}).kind,'wait')});
test('WAITING with resolved dependencies needs opt-in',()=>{const doc=mmDoc('WAITING');doc.tasks[0].status='DONE';doc.tasks[1].status='INTEGRATED';assert.equal(evaluateGithub(mm,'QA-004',doc,{state:'open'}).kind,'wait');assert.equal(evaluateGithub({...mm,autoResume:true},'QA-004',doc,{state:'open'}).reason,'DEPENDENCIES_READY')});
test('unmapped state never becomes ready',()=>{assert.equal(evaluateGithub({...mm,autoResume:true},'QA-004',mmDoc('UNRECOGNIZED'),{state:'open'}).kind,'unknown')});
test('ambiguous package never becomes ready',()=>{const doc=mmDoc();doc.tasks.push({...doc.tasks[2]});assert.equal(evaluateGithub(mm,'QA-004',doc,{state:'open'}).reason,'PACKAGE_NOT_UNIQUE')});
test('Example Alpha explicit ACTIVE and READY are coordinator authoritative',()=>{const cfg={...g,autoResume:false};for(const status of ['ACTIVE','READY'])assert.equal(evaluateGithub(cfg,'EX-1',[{id:'EX-1',status,dependencies:['EX-0']},{id:'EX-0',status:'REVIEW'}],{state:'open'}).kind,'ready')});
test('coordinator readiness does not replace UI or signal eligibility',()=>{const a=mk({autoContinue:true,delay:0,packageId:'QA-004',github:mm});const gh=evaluateGithub(mm,'QA-004',mmDoc(),{state:'open'});assert.equal(advance(a,{kind:'blocked',reason:'UI_ALERT'},gh,10).mode,'paused');assert.equal(advance(a,idle,gh,10).reason,'SIGNAL_MISSING');assert.equal(advance(a,busy,gh,10).state,'GENERATING')});

test('draft recovery preserves persisted identity, counters, deduplication and pending safeguards',()=>{
 const a=advance({...mk({autoContinue:true,delay:0}),cycles:2,consumedSignals:['old'],lastSent:9},{kind:'blocked',reason:'DRAFT_PRESENT'},null,10);
 const idle={kind:'idle',draftAbsent:true};
 const persisted=JSON.parse(JSON.stringify(a));
 const b=recoverDraftPause(persisted,idle,20);
 assert.equal(b.mode,'running');assert.equal(b.state,'CHECKING');assert.equal(b.readySignal,null);assert.equal(b.lastCheck,0);
 assert.equal(b.cycles,2);assert.equal(b.lastSent,9);assert.deepEqual(b.consumedSignals,['old']);assert.equal(b.id,a.id);
 assert.equal(advance(b,{kind:'idle',signalId:'old'},null,30).reason,'SIGNAL_CONSUMED');
 for(const x of [{...a,reason:'USER'},{...a,reason:'SEND_UNCERTAIN'},{...a,reason:'UI_ALERT'},{...a,mode:'stopped'},{...a,dispatch:{signalId:'old'}},{...a,pending:true},{...a,archivedAt:1}])assert.equal(recoverDraftPause(x,idle,20),x);
 for(const probe of [{kind:'busy',draftAbsent:true},{kind:'idle'},{kind:'unknown'},{kind:'missing'}])assert.equal(recoverDraftPause(a,probe,20),a);
 assert.equal(recoverDraftPause(a,{kind:'blocked',reason:'UI_ALERT'},20).reason,'UI_ALERT');
 assert.equal(recoverDraftPause({...a,config:{...a.config,maxCycles:2}},idle,20).reason,'MAX_CYCLES');
});

test('new configurations default to zero extra delay without changing readiness rules',()=>{
 for(const value of [undefined,null,'',0])assert.equal(config({delay:value}).delay,0);
 assert.equal(config({delay:10}).delay,10);assert.equal(config({delay:25}).delay,25);
 const a=mk({autoContinue:true});
 assert.equal(a.config.interval,30);
 assert.equal(advance(a,{kind:'idle',signalId:'fresh'},null,10).state,'READY');
 assert.equal(advance(a,{kind:'idle'},null,10).reason,'SIGNAL_MISSING');
 assert.equal(advance(a,busy,null,10).state,'GENERATING');
 assert.equal(advance(a,{kind:'blocked',reason:'DRAFT_PRESENT'},null,10).reason,'DRAFT_PRESENT');
 assert.equal(advance(a,{kind:'idle',signalId:'fresh'},{kind:'wait',reason:'GH_WAIT'},10).reason,'GH_WAIT');
 assert.equal(advance({...a,consumedSignals:['fresh']},{kind:'idle',signalId:'fresh'},null,10).reason,'SIGNAL_CONSUMED');
});
test('delay migration changes only the previous stored default and records completion',()=>{
 const old={agents:[{...mk({delay:10}),archivedAt:123,cycles:7,history:['fixture']},mk({delay:0}),mk({delay:17})],profiles:[{id:'p',defaults:{delay:10,interval:60}},{id:'q',defaults:{delay:0}},{id:'r',defaults:{delay:12}}],history:[{event:'fixture'}],token:'fictional'};
 const expected=structuredClone(old);
 expected.agents[0].config.delay=0;expected.profiles[0].defaults.delay=0;expected.defaultDelayMigrated=true;
 const migrated=migrateDefaultDelay(old);
 assert.deepEqual(migrated,expected);assert.equal(old.agents[0].config.delay,10);
 assert.equal(migrated.agents[1],old.agents[1]);assert.equal(migrated.profiles[2],old.profiles[2]);
 const persisted=JSON.parse(JSON.stringify(migrated));
 persisted.agents[0].config.delay=10;persisted.profiles[0].defaults.delay=10;
 assert.equal(migrateDefaultDelay(persisted),persisted);
 const empty=migrateDefaultDelay({agents:[],profiles:[]});
 assert.equal(empty.defaultDelayMigrated,true);assert.equal(migrateDefaultDelay(empty),empty);
});
