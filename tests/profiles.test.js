import {TEST_PROFILE as PROFILE_TEMPLATE} from './fixture-profile.js';
import {test} from 'node:test';import assert from 'node:assert/strict';import {profile,discover,packageFromTitle,projectId,PROFILE_TEMPLATE as NEW_PROJECT_TEMPLATE,GENERAL_PROFILE_TEMPLATE} from '../profiles.js';
const p=profile(PROFILE_TEMPLATE);const url=(n)=>`https://chatgpt.com/g/${p.project}-example-alpha/c/${n}`;const tab=(n,title)=>({id:n,title,url:url(n)});const row=(id,status='ACTIVE')=>({id,role:'A03',issue:339,status,dependencies:[]});const doc={tasks:[row('EX-085'),row('EX-082','REVIEW'),row('EX-083','WAITING')]};
test('project scope and exact passport',()=>{assert.equal(projectId(url(1)),p.project);assert.equal(packageFromTitle('Preber ex-085',p),'EX-085');assert.equal(packageFromTitle('EX-085 vs EX-082',p),null);assert.equal(packageFromTitle('EX-0850',p),null);});
test('automatic GitHub config',()=>{const [r]=discover([tab(1,'Dokončenie EX-085')],[],p,doc);assert.equal(r.config.name,'A03');assert.equal(r.config.github.issue,'339');assert.equal(r.config.github.branch,'main');assert.equal(r.config.packageId,'EX-085');assert.equal(r.reason,'');});
test('historic review not added',()=>{assert.equal(discover([tab(1,'EX-082')],[],p,doc)[0].reason,'TERMINAL');});
test('duplicate chat and duplicate package',()=>{const t=tab(1,'EX-085');const r=discover([t,{...t,id:2},tab(3,'EX-085')],[],p,doc);assert.equal(r[1].reason,'CONVERSATION_DUPLICATE');assert.equal(r[2].reason,'PACKAGE_DUPLICATE');});
test('existing tracked package',()=>{const [r]=discover([tab(1,'EX-085')],[],p,doc);assert.equal(discover([tab(2,'EX-085')],[{key:r.key,config:r.config}],p,doc)[0].reason,'PACKAGE_DUPLICATE');});
test('other project excluded',()=>{assert.equal(discover([{id:1,title:'EX-085',url:'https://chatgpt.com/c/abc'}],[],p,doc).length,0);});
test('15 independent packages',()=>{const rows=Array.from({length:15},(_,i)=>row('EX-'+String(i+1).padStart(3,'0')));assert.equal(discover(rows.map((r,i)=>tab(i+1,r.id)),[],p,{tasks:rows}).filter(r=>!r.reason).length,15);});
test('missing or ambiguous id',()=>{assert.equal(discover([tab(1,'EX-099'),tab(2,'EX-085 EX-082')],[],p,doc)[0].reason,'PACKAGE_NOT_UNIQUE');assert.equal(discover([tab(2,'EX-085 EX-082')],[],p,doc)[0].reason,'ID_NOT_UNIQUE');});

test('project and general profile defaults are zero; explicit custom delay stays available',()=>{
 assert.equal(NEW_PROJECT_TEMPLATE.defaults.delay,0);assert.equal(GENERAL_PROFILE_TEMPLATE.defaults.delay,0);
 const project=profile({...PROFILE_TEMPLATE,defaults:{...PROFILE_TEMPLATE.defaults,delay:undefined}});
 const general=profile({...GENERAL_PROFILE_TEMPLATE,name:'Fixture general'});
 assert.equal(project.defaults.delay,0);assert.equal(general.defaults.delay,0);
 assert.equal(discover([tab(1,'EX-085')],[],project,doc)[0].config.delay,0);
 assert.equal(profile({...general,defaults:{...general.defaults,delay:10}}).defaults.delay,10);
});
