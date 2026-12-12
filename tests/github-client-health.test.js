import test from 'node:test';
import assert from 'node:assert/strict';
import {githubClient,checkGithub} from '../github.js';
import {normalizeGithubHealth} from '../github-health.js';
import {config} from '../core.js';
const agent={config:config({github:{enabled:true,repo:'fixture/repo',issue:'1'}})};
const response=(status,headers={},data={state:'open',labels:[{name:'READY'}]})=>({status,ok:status===200,headers:{get:k=>headers[k]??null},json:async()=>data});
test('a rate-limit response prevents queued requests and persists the deadline across clients',async()=>{
 let now=1800000000000,calls=0,saved;
 const health=normalizeGithubHealth();
 const fetcher=async()=>{calls++;return response(429,{'retry-after':'90'});};
 const get=githubClient('',fetcher,{health,now:()=>now,onHealth:async h=>{saved=structuredClone(h);}});
 const result=await Promise.allSettled([get('https://api.github.com/a'),get('https://api.github.com/b')]);
 assert.equal(calls,1);assert.ok(result.every(x=>x.status==='rejected'));assert.equal(saved.backoffUntil,now+90000);
 const newClient=()=>githubClient('',async()=>{calls++;return response(200);},{health:normalizeGithubHealth(saved),now:()=>now});
 assert.equal((await checkGithub(agent,newClient())).kind,'unknown');assert.equal(calls,1);
 now+=90000;assert.equal((await checkGithub(agent,newClient())).kind,'ready');assert.equal(calls,2);
});
test('deduplicates requests and records successful reads; does not reuse readiness across clients',async()=>{
 let calls=0;const health=normalizeGithubHealth();const now=()=>1800000000000;
 const get=githubClient('',async()=>{calls++;return response(200);},{health,now});
 assert.deepEqual(await Promise.all([checkGithub(agent,get),checkGithub(agent,get)]),[{kind:'ready',status:'READY',reason:'GH_READY'},{kind:'ready',status:'READY',reason:'GH_READY'}]);
 assert.equal(calls,1);assert.equal(health.lastSuccessAt,now());
 const failing=githubClient('',async()=>response(404),{health,now});
 const gh=await checkGithub(agent,failing);assert.equal(gh.kind,'unknown');assert.match(gh.reason,/404.*repository/);
 assert.equal(health.lastSuccessAt,now());assert.match(health.lastError,/404/);
});
