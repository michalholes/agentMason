import test from 'node:test';
import assert from 'node:assert/strict';
import {PROFILE_TEMPLATE} from '../profiles.js';
import {exportConfiguration,validateConfiguration,previewConfiguration,applyConfiguration} from '../portability.js';

function example(id='p1',name='Example') {
  return {...structuredClone(PROFILE_TEMPLATE),id,name,
    github:{...structuredClone(PROFILE_TEMPLATE.github),repo:'example/project',path:'queue.json'}};
}
function state(){return {profiles:[example()],language:'sk',theme:'system',token:'SYNTHETIC_TOKEN',
  agents:[{id:'synthetic-agent'}],history:[{event:'synthetic history'}],session:'synthetic session'};}
test('local export projects allowlisted configuration only',()=>{
  const s=state();s.profiles[0].token='NESTED_SYNTHETIC';s.profiles[0].github.token='NESTED_SYNTHETIC';s.profiles[0].defaults.history=['NESTED_SYNTHETIC'];
  const result=exportConfiguration(s),json=JSON.stringify(result);
  assert.deepEqual(Object.keys(result),['format','version','profiles','preferences']);
  assert.doesNotMatch(json,/SYNTHETIC|synthetic-agent|synthetic history|synthetic session/);
  assert.deepEqual(validateConfiguration(result),result);
});
test('preview distinguishes new, changed and unchanged; import preserves unrelated data',()=>{
  const s=state();s.profiles.push(example('p2','Keep'),example('p3','Unchanged'));
  const incoming=exportConfiguration({...s,profiles:[example('p1','Renamed'),example('p3','Unchanged'),example('p4','New')],language:'en',theme:'dark'});
  const p=previewConfiguration(incoming,s);
  assert.deepEqual(p.changes.added.map(x=>x.id),['p4']);
  assert.deepEqual(p.changes.updated.map(x=>x.id),['p1']);
  assert.deepEqual(p.changes.unchanged.map(x=>x.id),['p3']);
  assert.equal(s.profiles[0].name,'Example');
  const next=applyConfiguration(incoming,s,p.revision);
  assert.deepEqual(next.profiles.map(x=>x.name),['Renamed','Keep','Unchanged','New']);
  assert.equal(next.token,s.token);assert.equal(next.agents,s.agents);assert.equal(next.history,s.history);
  assert.equal(next.language,'en');assert.equal(next.theme,'dark');
});
test('reject invalid format, preferences, duplicate IDs and invalid profiles',()=>{
  const c=exportConfiguration(state());
  for(const bad of [{...c,version:2},{...c,preferences:{language:'xx',theme:'dark'}},{...c,profiles:[example(),example()]},{...c,profiles:[{...example(),pattern:'['}]},{...c,profiles:[{...example(),id:''}]}])assert.throws(()=>validateConfiguration(bad));
});
test('stale preview cannot overwrite a concurrent configuration change',()=>{
  const s=state(),c=exportConfiguration(s),p=previewConfiguration(c,s);
  assert.throws(()=>applyConfiguration(c,{...s,theme:'dark'},p.revision),/preview again/);
});
