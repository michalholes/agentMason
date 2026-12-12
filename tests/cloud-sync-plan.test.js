import test from 'node:test';
import assert from 'node:assert/strict';
import {planConfigurationSync} from '../cloud-sync-plan.js';
import {exportConfiguration} from '../portability.js';
import {PROFILE_TEMPLATE} from '../profiles.js';
const p={...structuredClone(PROFILE_TEMPLATE),id:'fictional',name:'Example',github:{...structuredClone(PROFILE_TEMPLATE.github),repo:'example/project',path:'queue.json'}};
const configuration=()=>exportConfiguration({profiles:[p],language:'sk',theme:'system'});
test('disabled sync neither validates nor plans any operation',()=>{
  assert.deepEqual(planConfigurationSync({enabled:false}),{status:'disabled'});
});
test('first connection to differing remote requires explicit choice',()=>{
  const local=configuration(),remote=structuredClone(local);
  remote.preferences.theme='dark';
  const input={enabled:true,local,remote};
  assert.equal(planConfigurationSync(input).status,'initial-conflict');
  assert.deepEqual(planConfigurationSync({...input,initialChoice:'local'}),{status:'ready',configuration:local,upload:true,applyLocal:false});
  assert.deepEqual(planConfigurationSync({...input,initialChoice:'remote'}),{status:'ready',configuration:remote,upload:false,applyLocal:true});
  assert.deepEqual(planConfigurationSync({enabled:true,local,remote:local}),{status:'ready',configuration:local,upload:false,applyLocal:false});
});
test('empty remote may be initialized only when no previous common base exists',()=>{
  const local=configuration();
  assert.deepEqual(planConfigurationSync({enabled:true,local}),{status:'ready',configuration:local,upload:true,applyLocal:false});
  assert.equal(planConfigurationSync({enabled:true,local,base:local}).status,'remote-missing');
});
test('independent edits merge and a resolved conflict can be planned',()=>{
  const base=configuration(),local=structuredClone(base),remote=structuredClone(base);
  local.preferences.theme='dark';remote.preferences.language='en';
  const result=planConfigurationSync({enabled:true,base,local,remote});
  assert.equal(result.upload,true);assert.equal(result.applyLocal,true);
  assert.deepEqual(result.configuration.preferences,{language:'en',theme:'dark'});
  remote.preferences.theme='light';
  assert.equal(planConfigurationSync({enabled:true,base,local,remote}).status,'conflict');
  assert.equal(planConfigurationSync({enabled:true,base,local,remote,choices:{'preference:theme':'remote'}}).configuration.preferences.theme,'light');
});
test('valid independent edits that produce invalid combined configuration are not applied',()=>{
  const base=configuration(),local=structuredClone(base),remote=structuredClone(base);
  local.profiles[0].github.map.ready.push('NEW');
  remote.profiles[0].github.map.stop.push('NEW');
  const result=planConfigurationSync({enabled:true,base,local,remote});
  assert.deepEqual(result,{status:'invalid-combination',configuration:null});
});
