import test from 'node:test';
import assert from 'node:assert/strict';
import {projectCloudConfiguration,validateCloudConfiguration,describeCloudConfiguration,encryptCloudConfiguration,decryptCloudConfiguration} from '../cloud-configuration.js';

const key='https://chatgpt.com/c/fictional';
const state={profiles:[],language:'sk',theme:'system',token:'SYNTHETIC_OWN_TOKEN',session:'SYNTHETIC_SESSION',
  agents:[{key,url:'https://chatgpt.com/g/g-p-example/c/fictional?discard=yes',id:'local-id',tabId:123,
    config:{name:'Example',packageId:'EX-001',prompt:'Continue',github:{enabled:false}},
    mode:'running',state:'SENDING',cycles:4,lastSent:1234,dispatch:{signalId:'SYNTHETIC_SIGNAL'},readySignal:'SYNTHETIC_SIGNAL',
    consumedSignals:['SYNTHETIC_SIGNAL'],conversationContent:'SYNTHETIC_CONTENT'}],
  history:[{at:1234,agent:'Example',packageId:'EX-001',event:'START',content:'SYNTHETIC_CONTENT'}]};
test('cloud defaults contain configuration only; categories are independently opt-in',()=>{
  const base=projectCloudConfiguration(state);
  assert.deepEqual(base.optional,{});
  for(const category of ['githubToken','inventory','history','statistics']){
    const p=projectCloudConfiguration(state,{[category]:true});
    assert.deepEqual(Object.keys(p.optional),[category]);
    assert.deepEqual(validateCloudConfiguration(p),p);
  }
  assert.doesNotMatch(JSON.stringify(base),/SYNTHETIC|fictional/);
});
test('inventory/history/statistics omit runtime state, tab IDs and conversation contents',()=>{
  const p=projectCloudConfiguration(state,{inventory:true,history:true,statistics:true});
  const item=p.optional.inventory[0];
  assert.deepEqual(Object.keys(item),['key','url','config']);
  assert.equal(item.url,'https://chatgpt.com/g/g-p-example/c/fictional');
  assert.deepEqual(p.optional.history,[{at:1234,agent:'Example',packageId:'EX-001',event:'START'}]);
  assert.deepEqual(p.optional.statistics,[{key,cycles:4,lastSent:1234}]);
  assert.doesNotMatch(JSON.stringify(p),/SYNTHETIC|tabId|consumedSignals|dispatch|local-id|discard=yes/);
});
test('encrypted cloud round trip and preview do not expose credential values',async()=>{
  const selection={githubToken:true,inventory:true,history:true,statistics:true};
  const envelope=await encryptCloudConfiguration(state,selection,'password');
  assert.doesNotMatch(JSON.stringify(envelope),/SYNTHETIC|fictional/);
  const payload=await decryptCloudConfiguration(envelope,'password');
  assert.deepEqual(payload,projectCloudConfiguration(state,selection));
  assert.deepEqual(describeCloudConfiguration(payload).optional,{githubToken:'included',inventory:1,history:1,statistics:1});
  assert.doesNotMatch(JSON.stringify(describeCloudConfiguration(payload)),/SYNTHETIC/);
});
test('invalid optional data is rejected and extra runtime fields are projected out',()=>{
  const p=projectCloudConfiguration(state,{inventory:true,statistics:true});
  const bad=structuredClone(p);bad.optional.inventory[0].key='https://chatgpt.com/c/other';
  assert.throws(()=>validateCloudConfiguration(bad),/identity mismatch/);
  const duplicate=structuredClone(p);duplicate.optional.statistics.push(duplicate.optional.statistics[0]);
  assert.throws(()=>validateCloudConfiguration(duplicate),/Duplicate/);
  const injected=structuredClone(p);injected.optional.inventory[0].dispatch='SYNTHETIC_SIGNAL';
  assert.deepEqual(validateCloudConfiguration(injected),p);
});
