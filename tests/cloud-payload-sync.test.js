import test from 'node:test';
import assert from 'node:assert/strict';
import {projectCloudConfiguration} from '../cloud-configuration.js';
import {planCloudPayloadSync} from '../cloud-payload-sync.js';
const agent=id=>({key:'https://chatgpt.com/c/'+id,url:'https://chatgpt.com/c/'+id,config:{name:id},cycles:1,lastSent:null});
const event=at=>({at,agent:'Example',packageId:'EX-001',event:'START'});
const state={profiles:[],language:'sk',theme:'system',token:'SYNTHETIC_BASE',agents:[agent('one')],history:[event(1)]};
const all={githubToken:true,inventory:true,history:true,statistics:true};
const payload=(s=state,selection=all)=>projectCloudConfiguration(s,selection);
test('disabled sync produces no plan and first connection preserves unselected remote categories',()=>{
  assert.deepEqual(planCloudPayloadSync({enabled:false}),{status:'disabled'});
  const local=payload(state,{}),remote=payload();
  const result=planCloudPayloadSync({enabled:true,local,remote});
  assert.equal(result.status,'ready');assert.equal(result.upload,false);assert.equal(result.applyLocal,false);
  assert.deepEqual(result.localPayload.optional,{});
  assert.deepEqual(result.remotePayload.optional,remote.optional);
  assert.deepEqual(result.commonBase.optional,{});
});
test('independent selected category and record changes merge with existing common base',()=>{
  const base=payload(),local=payload({...state,token:'SYNTHETIC_LOCAL',agents:[...state.agents,agent('two')],history:[...state.history,event(2)]});
  const remote=payload({...state,theme:'dark',agents:[...state.agents,agent('three')],history:[...state.history,event(3)]});
  const result=planCloudPayloadSync({enabled:true,base,local,remote});
  assert.equal(result.status,'ready');
  assert.equal(result.remotePayload.optional.githubToken,'SYNTHETIC_LOCAL');
  assert.deepEqual(result.localPayload.optional.inventory.map(x=>x.key),['one','two','three'].map(x=>'https://chatgpt.com/c/'+x));
  assert.deepEqual(result.localPayload.optional.history.map(x=>x.at),[3,2,1]);
  assert.equal(result.localPayload.configuration.preferences.theme,'dark');
  assert.equal(result.upload,true);assert.equal(result.applyLocal,true);
});
test('concurrent token changes and initial category differences require redacted explicit choices',()=>{
  const base=payload(),local=payload({...state,token:'SYNTHETIC_LOCAL'}),remote=payload({...state,token:'SYNTHETIC_REMOTE'});
  for(const common of [base,null]){
    const result=planCloudPayloadSync({enabled:true,base:common,local,remote});
    assert.equal(result.status,'conflict');assert.equal(result.conflicts[0].key,'optional:githubToken');
    assert.doesNotMatch(JSON.stringify(result),/SYNTHETIC/);
    const resolved=planCloudPayloadSync({enabled:true,base:common,local,remote,choices:{'optional:githubToken':'remote'}});
    assert.equal(resolved.localPayload.optional.githubToken,'SYNTHETIC_REMOTE');
  }
});
test('missing previously synchronized category is not an implicit deletion or upload',()=>{
  const base=payload(),local=payload(),remote=payload(state,{inventory:true,history:true,statistics:true});
  const result=planCloudPayloadSync({enabled:true,base,local,remote});
  assert.equal(result.status,'conflict');
  assert.deepEqual(result.conflicts,[{key:'optional:githubToken',category:'githubToken',kind:'remote-category-missing',local:'present',remote:'absent'}]);
});
test('concurrent edits to the same inventory record require explicit record-level decision',()=>{
  const base=payload(),local=payload({...state,agents:[{...agent('one'),config:{name:'Local'}}]}),remote=payload({...state,agents:[{...agent('one'),config:{name:'Remote'}}]});
  const result=planCloudPayloadSync({enabled:true,base,local,remote});
  const key='optional:inventory:https://chatgpt.com/c/one';
  assert.equal(result.conflicts[0].key,key);
  const resolved=planCloudPayloadSync({enabled:true,base,local,remote,choices:{[key]:'local'}});
  assert.equal(resolved.localPayload.optional.inventory[0].config.name,'Local');
});
