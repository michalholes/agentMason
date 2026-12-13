import test from 'node:test';
import assert from 'node:assert/strict';
import {metadataLink,projectOverview} from '../project-intelligence.js';

const repo='example/project';
const profile={github:{repo,collection:'packages',idField:'id',statusField:'status',dependencyField:'dependencies'},issueField:'issue'};
const agent=(packageId,issue,extra={})=>({config:{packageId,github:{enabled:true,repo,issue}},...extra});

test('metadata links validate numbers and canonical same-repository URLs',()=>{
  assert.deepEqual(metadataLink(repo,'issues',[7,'7','https://github.com/example/project/issues/7']),{
    state:'validated',number:7,url:'https://github.com/example/project/issues/7'});
  assert.equal(metadataLink(repo,'pull',[null,'']).state,'missing');
  assert.equal(metadataLink(repo,'pull',[7,8]).state,'ambiguous');
  for(const value of ['javascript:alert(1)','https://github.com/other/project/pull/7',
    'https://github.com/example/project/issues/7','https://github.com/example/project/pull/7?x=1',
    'https://github.com.evil.test/example/project/pull/7',0,-1,1.2,Number.MAX_SAFE_INTEGER+1]){
    assert.deepEqual(metadataLink(repo,'pull',[value]),{state:'invalid',url:null});
  }
  assert.equal(metadataLink('../project','issues',[1]).state,'invalid');
});

test('queue overview counts queue status separately from tracked conversations',()=>{
  const doc={packages:[
    {id:'EX-001',issue:1,pr:12,status:'REVIEW',dependencies:['EX-002','EX-999']},
    {id:'EX-002',issue:2,status:'DONE'},
    {id:'EX-003',status:'WAITING'}
  ]};
  const overview=projectOverview(doc,profile,[agent('EX-001','1'),agent('EX-002','2',{archivedAt:4}),
    {config:{packageId:'EX-003',github:{enabled:true,repo:'other/project',issue:3}}}]);
  assert.equal(overview.total,3);
  assert.deepEqual({...overview.statuses},{REVIEW:1,DONE:1,WAITING:1});
  assert.equal(overview.reviewBacklog,1);
  assert.equal(overview.withoutMonitoredConversation,2);
  assert.equal(overview.packages[0].monitoredCount,1);
  assert.deepEqual(overview.packages[0].unresolvedDependencies,['EX-999']);
  assert.equal(overview.packages[0].pr.url,'https://github.com/example/project/pull/12');
  assert.equal(overview.packages[2].issue.state,'missing');
});
test('conflicts and duplicate package identities are explicit',()=>{
  const doc={packages:[{id:'EX-001',issue:1,status:'READY'},{id:'EX-002',issue:2},
    {id:'ex-002',issue:3},{id:'EX-003',dependencies:'EX-002'}]};
  const result=projectOverview(doc,profile,[agent('EX-001','99'),agent('EX-002','2')]);
  assert.equal(result.packages[0].issue.state,'ambiguous');
  assert.equal(result.packages[1].issue.state,'ambiguous');
  assert.equal(result.packages[1].monitoredCount,null);
  assert.equal(result.ambiguousPackages,2);
  assert.equal(result.packages[3].validDependencies,false);
});
test('object collection and configured fields are supported',()=>{
  const p={...profile,issueField:'ticket',github:{...profile.github,collection:'queue',idField:'key',statusField:'phase',dependencyField:'needs'}};
  const result=projectOverview({queue:{'EX-001':{ticket:'4',phase:'review',needs:[]}}},p);
  assert.equal(result.packages[0].id,'EX-001');
  assert.equal(result.packages[0].issue.number,4);
  assert.equal(result.reviewBacklog,1);
  assert.throws(()=>projectOverview({},p),/collection not found/);
});
