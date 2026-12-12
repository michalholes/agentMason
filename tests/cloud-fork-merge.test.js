import test from 'node:test';
import assert from 'node:assert/strict';
import {projectCloudConfiguration} from '../cloud-configuration.js';
import {PROFILE_TEMPLATE} from '../profiles.js';
import {forkAncestry,planForkMerge} from '../cloud-fork-merge.js';

const profile={...structuredClone(PROFILE_TEMPLATE),id:'fictional',name:'Example',github:{...structuredClone(PROFILE_TEMPLATE.github),repo:'example/project',path:'queue.json'}};
const agent=id=>({key:'https://chatgpt.com/c/'+id,url:'https://chatgpt.com/c/'+id,config:{name:id},cycles:1,lastSent:null});
const state={profiles:[profile],theme:'system',language:'sk',token:'SYNTHETIC_BASE',agents:[agent('one')],history:[]};
const all={githubToken:true,inventory:true,history:true,statistics:true};
const payload=(patch={},selection=all)=>projectCloudConfiguration({...state,...patch},selection);
const rev=(id,parent,patch={},selection=all)=>({id,parent,payload:payload(patch,selection)});
const key=(...path)=>JSON.stringify(path);

test('unique maximal common ancestor supports three independent edits',()=>{
  const root=rev('root',null),base=rev('base','root');
  const a=rev('a','base',{theme:'dark'}),b=rev('b','base',{language:'en'}),c=rev('c','base',{profiles:[{...profile,name:'Renamed'}]});
  const records=[c,root,b,base,a];
  assert.deepEqual(forkAncestry(records),{status:'fork',heads:['a','b','c'],bases:['base']});
  const result=planForkMerge(records);
  assert.equal(result.status,'ready');
  assert.deepEqual(result.payload.configuration.preferences,{language:'en',theme:'dark'});
  assert.equal(result.payload.configuration.profiles[0].name,'Renamed');
  assert.deepEqual(planForkMerge([...records].reverse()),result);
});
test('independent edits within a profile merge, deletion versus edit conflicts',()=>{
  const root=rev('root',null);
  const a=rev('a','root',{profiles:[{...profile,name:'Renamed'}]});
  const b=rev('b','root',{profiles:[{...profile,github:{...profile.github,branch:'dev'}}]});
  const merged=planForkMerge([root,a,b]);
  assert.equal(merged.status,'ready');
  assert.equal(merged.payload.configuration.profiles[0].name,'Renamed');
  assert.equal(merged.payload.configuration.profiles[0].github.branch,'dev');
  const c=rev('c','root',{profiles:[]});
  const conflict=planForkMerge([root,a,c]);
  assert.equal(conflict.status,'fork-conflict');
  assert.equal(conflict.conflicts[0].key,key('profile','fictional'));
  assert.equal(planForkMerge([root,a,c],{[key('profile','fictional')]:'c'}).payload.configuration.profiles.length,0);
});
test('conflicting preferences and optional token choices are explicit and token-redacted',()=>{
  const root=rev('root',null);
  const a=rev('a','root',{theme:'light',token:'SYNTHETIC_A'});
  const b=rev('b','root',{theme:'dark',token:'SYNTHETIC_B'});
  const records=[root,a,b],result=planForkMerge(records);
  assert.equal(result.status,'fork-conflict');
  assert.doesNotMatch(JSON.stringify(result),/SYNTHETIC/);
  const choices={[key('preference','theme')]:'a',[key('optional','githubToken')]:'b'};
  const resolved=planForkMerge(records,choices);
  assert.equal(resolved.status,'ready');
  assert.equal(resolved.payload.configuration.preferences.theme,'light');
  assert.equal(resolved.payload.optional.githubToken,'SYNTHETIC_B');
  assert.equal(planForkMerge(records,{...choices,unknown:'a'}).status,'invalid-fork-choice');
  assert.equal(planForkMerge(records,{...choices,[key('preference','theme')]:'missing'}).status,'invalid-fork-choice');
});
test('independent optional record additions merge and omission does not delete',()=>{
  const root=rev('root',null),a=rev('a','root',{agents:[agent('one'),agent('two')]}),b=rev('b','root',{agents:[agent('one'),agent('three')]});
  const c=rev('c','root',{language:'en'},{});
  const result=planForkMerge([root,a,b,c]);
  assert.equal(result.status,'ready');
  assert.deepEqual(result.payload.optional.inventory.map(x=>x.key),['one','two','three'].map(x=>'https://chatgpt.com/c/'+x));
  assert.equal(result.payload.optional.githubToken,'SYNTHETIC_BASE');
  assert.equal(result.payload.configuration.preferences.language,'en');
});
test('independent roots and criss-cross ancestry do not invent a common base',()=>{
  const a=rev('a',null,{theme:'light'}),b=rev('b',null,{theme:'dark'});
  assert.deepEqual(forkAncestry([a,b]),{status:'fork',heads:['a','b'],bases:[]});
  assert.equal(planForkMerge([a,b]).status,'fork-conflict');
  const c={id:'c',parents:['a','b'],payload:payload({theme:'light'})};
  const d={id:'d',parents:['a','b'],payload:payload({theme:'dark'})};
  assert.deepEqual(forkAncestry([a,b,c,d]),{status:'fork',heads:['c','d'],bases:['a','b']});
  assert.equal(planForkMerge([a,b,c,d]).status,'fork-conflict');
  assert.equal(planForkMerge([a,b,c,d],{[key('preference','theme')]:'d'}).payload.configuration.preferences.theme,'dark');
  assert.equal(planForkMerge([a]).status,'ready');
  assert.equal(planForkMerge([{...a,parent:'missing'}]).status,'invalid-journal');
});
