import test from 'node:test';
import assert from 'node:assert/strict';
import {inferQueueSchemas} from '../profile-discovery.js';
import {discoveryRequest} from '../github-profile-discovery.js';
import {githubClient} from '../github.js';
import {evaluateGithub} from '../core.js';
const pattern='\\bAU-\\d+\\b';
const observed={pattern,ids:['AU-005']};
const packages=[
  {id:'AU-005',status:'READY',dependencies:['AU-004'],role:'A05',issue:5},
  {id:'AU-004',status:'DONE',dependencies:[],role:'A02',issue:4}
];
test('actual package evidence and standard fields',()=>{
  const results=inferQueueSchemas({packages},observed);
  assert.equal(results.length,1);
  const c=results[0];
  assert.deepEqual(c,{collection:'packages',idField:'id',statusField:'status',dependencyFields:['dependencies'],roleFields:['role'],issueFields:['issue'],matchedIds:['AU-005'],observedMatches:1,statuses:['DONE','READY'],rowCount:2});
  assert.equal(evaluateGithub({path:'queue.json',...c,map:{ready:['READY'],wait:[],stop:['DONE']}},'AU-005',{packages},null).kind,'ready');
});
test('alternate nested field paths and root array',()=>{
  const rows=packages.map(p=>({meta:{taskId:p.id,assignee:p.role,ticket:p.issue},phase:p.status,requires:p.dependencies}));
  const [r]=inferQueueSchemas({workflow:{items:rows}},observed);
  assert.equal(r.collection,'workflow.items');assert.equal(r.idField,'meta.taskId');assert.equal(r.statusField,'phase');
  assert.deepEqual(r.dependencyFields,['requires']);assert.deepEqual(r.roleFields,['meta.assignee']);assert.deepEqual(r.issueFields,['meta.ticket']);
  assert.equal(inferQueueSchemas(rows,observed)[0].collection,'');
});
test('keyed object uses compatible synthetic ID',()=>{
  const rows=Object.fromEntries(packages.map(({id,...rest})=>[id,rest]));
  const [r]=inferQueueSchemas({work:rows},observed);
  assert.equal(r.collection,'work');assert.equal(r.idField,'id');
});
test('preserve ambiguous schemas and optional mappings; missing fields remain missing',()=>{
  const rows=packages.map(({id,status,role})=>({id,status,phase:status,role,agent:role}));
  const candidates=inferQueueSchemas({a:rows,b:rows},observed);
  assert.equal(candidates.length,4);
  for(const c of candidates){assert.deepEqual(c.roleFields,['role','agent']);assert.deepEqual(c.issueFields,[]);assert.deepEqual(c.dependencyFields,[]);}
});
test('reject duplicate, lowercase incompatible and unrelated IDs',()=>{
  assert.deepEqual(inferQueueSchemas({packages:[packages[0],packages[0]]},observed),[]);
  assert.deepEqual(inferQueueSchemas({packages:[{...packages[0],id:'au-005'}]},observed),[]);
  assert.deepEqual(inferQueueSchemas({packages}, {...observed,ids:['AU-999']}),[]);
  assert.deepEqual(inferQueueSchemas({packages},{pattern:'['}),[]);
});
test('GET repository list, default branch, alternative queue paths and real schema',async()=>{
  const seen=[];
  const get=async url=>{
    seen.push(url);
    if(url.includes('/user/repos?'))return [{full_name:'fixture/example',default_branch:'trunk',name:'example'}];
    if(url.endsWith('/branches/trunk'))return {commit:{commit:{tree:{sha:'a'.repeat(40)}}}};
    if(url.includes('/git/trees/'))return {tree:[{type:'blob',path:'work/board.json'},{type:'blob',path:'README.md'}]};
    if(url.includes('/contents/'))return {type:'file',encoding:'base64',content:Buffer.from(JSON.stringify({packages})).toString('base64')};
    throw Error('Unexpected URL');
  };
  const [repo]=(await discoveryRequest({action:'repositories'},get,{hasToken:true})).repositories;
  assert.deepEqual(repo,{repo:'fixture/example',branch:'trunk',name:'example'});
  const paths=await discoveryRequest({action:'paths',...repo},get);
  assert.deepEqual(paths,{paths:['work/board.json'],incomplete:false});
  assert.equal((await discoveryRequest({action:'schema',...repo,path:paths.paths[0],...observed},get)).length,1);
  assert.ok(seen.every(u=>u.startsWith('https://api.github.com/')));
});
test('validate inputs, public search, malformed JSON and backoff',async()=>{
  let n=0; const get=async url=>{n++;assert.ok(url.includes('search/repositories?q=Example%20in%3Aname'));return {items:[],total_count:0};};
  await assert.rejects(discoveryRequest({action:'repository',repo:'../foo'},get),/Repository/);
  await assert.rejects(discoveryRequest({action:'schema',repo:'fixture/example',branch:'main',path:'../private.json'},get),/path/);
  assert.equal(n,0);
  assert.deepEqual(await discoveryRequest({action:'repositories',query:'Example'},get),{repositories:[],more:false,incomplete:false});
  await assert.rejects(discoveryRequest({action:'schema',repo:'fixture/example',branch:'main',path:'queue.json',...observed},async()=>({type:'file',encoding:'base64',content:'bm90IGpzb24='})));
  const blocked=githubClient('',async()=>{throw Error('must not fetch')},{health:{backoffUntil:Date.now()+60000}});
  await assert.rejects(discoveryRequest({action:'repository',repo:'fixture/example'},blocked),/rate limit/);
});
test('a status alias used as the ID cannot double as the status field',()=>{
  const doc={items:[{state:'AU-005',label:'Example one'},{state:'AU-004',label:'Example two'}]};
  assert.deepEqual(inferQueueSchemas(doc,observed),[]);
});
test('a status alias used as ID leaves a distinct real status candidate',()=>{
  const doc={items:[{state:'AU-005',phase:'READY'},{state:'AU-004',phase:'DONE'}]};
  const candidates=inferQueueSchemas(doc,observed);
  assert.equal(candidates.length,1);
  const c=candidates[0];
  assert.equal(c.idField,'state');
  assert.equal(c.statusField,'phase');
  assert.deepEqual(c.statuses,['DONE','READY']);
  assert.equal(evaluateGithub({path:'queue.json',...c,map:{ready:['READY'],wait:[],stop:['DONE']}},'AU-005',doc,null).kind,'ready');
});

test('canonical role code and descriptive role_name establish a preferred mapping',()=>{
  const doc={items:[{id:'AU-005',status:'READY',role:'A05',role_name:'Example development',issue:5,dependencies:[]},{id:'AU-004',status:'DONE',role:'A02',role_name:'Example quality assurance',issue:4,dependencies:[]}]};
  const [c]=inferQueueSchemas(doc,observed);
  assert.deepEqual(c.roleFields,['role','role_name']);
  assert.equal(c.preferredRoleField,'role');
  const ambiguous=structuredClone(doc);
  ambiguous.items[0].role_name='A07';
  assert.equal(inferQueueSchemas(ambiguous,observed)[0].preferredRoleField,undefined);
  const extra=structuredClone(doc);extra.items.forEach(r=>r.agent='A08');
  assert.equal(inferQueueSchemas(extra,observed)[0].preferredRoleField,undefined);
});
