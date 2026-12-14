import test from 'node:test';
import assert from 'node:assert/strict';
import {GENERAL_PROFILE_TEMPLATE,PROFILE_TEMPLATE,profile,discover,packageFromTitle} from '../profiles.js';
import {exportConfiguration,validateConfiguration,previewConfiguration,applyConfiguration} from '../portability.js';
import {registrationCandidates} from '../registration.js';
const general=profile({...GENERAL_PROFILE_TEMPLATE,id:'general-1',name:'Ordinary conversations',defaults:{prompt:'Review',interval:60,delay:20,maxCycles:4}});
const project=profile({...PROFILE_TEMPLATE,id:'project-1',name:'Example project',github:{...PROFILE_TEMPLATE.github,repo:'example/project',path:'queue.json'}});
const tab=(id,title='Ordinary discussion')=>({id,title,url:'https://chatgpt.com/c/fictional-'+id,status:'complete'});
test('general profile requires no project, regex, package or GitHub settings',()=>{
 assert.equal(general.kind,'general');
 assert.equal(general.project,'');assert.equal(general.pattern,'');
 assert.equal(general.github.enabled,false);
 assert.equal(general.defaults.autoContinue,false);
 assert.equal(general.autoRegister,false);assert.equal(general.autoStart,false);
 assert.equal(packageFromTitle('EX-123',general),null);
 assert.equal(profile({...general,github:{enabled:true,repo:'invalid'},autoRegister:true,autoStart:true,defaults:{...general.defaults,autoContinue:true}}).github.enabled,false);
});
test('local discovery reuses settings and requires no queue document',()=>{
 const rows=discover([tab(1),tab(2,'Another topic'),tab(3,'EX-123'),{id:4,url:'https://example.com/'}],[],general);
 assert.equal(rows.length,3);
 for(const r of rows){
  assert.equal(r.reason,'');assert.equal(r.packageId,'');assert.equal(r.config.github.enabled,false);
  assert.equal(r.config.autoContinue,false);assert.equal(r.config.interval,60);assert.equal(r.config.delay,20);
  assert.equal(r.config.prompt,'Review');assert.equal(r.config.maxCycles,4);
  assert.equal(r.config.name,r.title);
 }
 assert.equal(registrationCandidates([tab(1)],[],[general]).length,0);
});
test('local discovery rejects existing conversations, duplicate tabs and unavailable tabs',()=>{
 const a=tab(1),b=tab(2);
 const rows=discover([a,b,{...b,id:3},{...tab(4),discarded:true},{...tab(5),status:'loading'}],[{key:a.url}],general);
 assert.deepEqual(rows.map(r=>r.reason),['CONVERSATION_DUPLICATE','','CONVERSATION_DUPLICATE','BULK_STALE_TAB','BULK_STALE_TAB']);
});
test('local discovery prefers an available duplicate without reserving unavailable keys',()=>{
 const a=tab(1),b=tab(2),c=tab(3),d=tab(4);
 const rows=discover([
  {...a,id:10,discarded:true},{...a,id:11,status:'loading'},a,{...a,id:12},
  b,{...b,id:20,discarded:true},
  {...c,id:30,discarded:true},{...c,id:31,status:'loading'},
  {...d,id:40,discarded:true},d
 ],[{key:d.url}],general);
 assert.deepEqual(rows.map(r=>r.reason),[
  'BULK_STALE_TAB','BULK_STALE_TAB','','CONVERSATION_DUPLICATE',
  '','CONVERSATION_DUPLICATE',
  'BULK_STALE_TAB','BULK_STALE_TAB',
  'CONVERSATION_DUPLICATE','CONVERSATION_DUPLICATE'
 ]);
 assert.deepEqual(rows.filter(r=>!r.reason).map(r=>r.tabId),[1,2]);
});
test('mixed profile portability roundtrip and legacy profile compatibility',()=>{
 const state={profiles:[project,general],language:'sk',theme:'system',agents:[],history:[]};
 const data=exportConfiguration(state);
 assert.deepEqual(validateConfiguration(data),data);
 assert.equal(data.profiles[0].kind,undefined);assert.equal(data.profiles[0].github.enabled,true);
 assert.equal(data.profiles[1].kind,'general');
 const preview=previewConfiguration(data,state);
 assert.equal(preview.changes.unchanged.length,2);
 assert.deepEqual(applyConfiguration(data,state,preview.revision).profiles,state.profiles);
 const invalid=structuredClone(data);invalid.profiles[1].github.enabled=true;
 assert.throws(()=>validateConfiguration(invalid));
});
