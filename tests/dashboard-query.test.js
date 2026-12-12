import test from 'node:test';
import assert from 'node:assert/strict';
import {filterDashboardRows} from '../dashboard-query.js';
const row=(id,title,projectKey,state,cycles,lastActivity,role,gh)=>({agent:{id,state,cycles,lastActivity,config:{packageId:id,name:role},githubState:{status:gh}},display:{title,details:role},projectKey,projectName:projectKey==='p1'?'Alpha':'Beta',stateLabel:state==='WAITING'?'Čaká':state});
const rows=[row('EX-010','Červený 10','p1','WAITING',4,100,'Developer','WAITING'),row('EX-002','Červený 2','p2','READY',9,300,'Reviewer','ACTIVE'),row('EX-003','Blue','p1','STOPPED',0,200,'Developer','DONE')];
const ids=items=>items.map(x=>x.agent.id);
test('search combines accent-insensitive title, package and role tokens',()=>{
 assert.deepEqual(ids(filterDashboardRows(rows,{query:'cerveny reviewer EX-002'})),['EX-002']);
 assert.deepEqual(ids(filterDashboardRows(rows,{query:'caka'})),['EX-010']);
});
test('project and status filters compose, including GitHub status',()=>{
 assert.deepEqual(ids(filterDashboardRows(rows,{project:'p1',status:'DONE'})),['EX-003']);
 assert.deepEqual(ids(filterDashboardRows(rows,{project:'p2',status:'WAITING'})),[]);
});
test('activity, cycles and numeric name ordering do not mutate inputs',()=>{
 assert.deepEqual(ids(filterDashboardRows(rows)),['EX-002','EX-003','EX-010']);
 assert.deepEqual(ids(filterDashboardRows(rows,{sort:'cycles-asc'})),['EX-003','EX-010','EX-002']);
 assert.deepEqual(ids(filterDashboardRows(rows,{sort:'name-asc'},'sk')),['EX-003','EX-002','EX-010']);
 assert.deepEqual(ids(rows),['EX-010','EX-002','EX-003']);
});
test('a selected filter remains valid when refresh temporarily omits matches',()=>{
 const selection={project:'p2',query:'reviewer',status:'READY'};
 assert.deepEqual(filterDashboardRows(rows.filter(r=>r.projectKey==='p1'),selection),[]);
 assert.deepEqual(ids(filterDashboardRows(rows,selection)),['EX-002']);
});
