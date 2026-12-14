import test from 'node:test';
import assert from 'node:assert/strict';
import {projectNameHint,matchingRepositories,searchProfile,proposedProfile,discoveryMappings} from '../profile-discovery-flow.js';
import {suggestedProfile} from '../profile-prefixes.js';
const draft=suggestedProfile({prefix:'AU',project:'g-p-example'});
const repo={repo:'fictional/AudioExample',name:'AudioExample',branch:'trunk'};
const alternative={repo:'fictional/Auxiliary',name:'Auxiliary',branch:'main'};
const schema={collection:'work.items',idField:'key',statusField:'state',dependencyFields:['deps'],roleFields:['agent'],issueFields:['ticket'],matchedIds:['AU-005'],observedMatches:1,statuses:['READY']};
test('project name hint comes from one local project slug, never an ambiguous slug',()=>{
  const t={url:'https://chatgpt.com/g/g-p-example-audio-example/c/one'};
  assert.equal(projectNameHint([t],draft),'audio-example');
  assert.equal(projectNameHint([t,{url:'https://chatgpt.com/g/g-p-example-other/c/two'}],draft),'');
  assert.deepEqual(matchingRepositories([alternative,repo],'audio-example','AU'),[repo,alternative]);
});
test('discover all matching queue paths, preserve alternative repository selection and schema ambiguity',async()=>{
  const seen=[];
  const request=async m=>{
    seen.push(m);
    if(m.action==='repositories')return {repositories:[repo,alternative],more:false};
    if(m.action==='paths')return {paths:m.repo===repo.repo?['misc.json','coordination/QUEUE.json','work/board.json']:[]};
    if(m.path==='misc.json')throw Error('Malformed JSON');
    return [schema];
  };
  const r=await searchProfile({draft,ids:['AU-005'],hint:'AudioExample',prefix:'AU',request});
  assert.equal(r.candidates.length,2);
  assert.deepEqual(r.scanned,[repo.repo,alternative.repo]);
  assert.equal(r.repositories.length,2);
  assert.equal(r.errors.length,1);
  assert.equal(seen.find(m=>m.action==='schema').path,'coordination/QUEUE.json');
  assert.deepEqual(seen.find(m=>m.action==='schema').ids,['AU-005']);
  const p=proposedProfile(draft,r.candidates[0],{dependency:'deps',role:'agent',issue:'ticket'});
  assert.equal(p.github.repo,repo.repo);assert.equal(p.github.branch,'trunk');
  assert.equal(p.github.collection,'work.items');assert.equal(p.github.dependencyField,'deps');
  assert.equal(p.roleField,'agent');assert.equal(p.issueField,'ticket');
  assert.equal(p.autoRegister,false);assert.equal(p.autoStart,false);assert.equal(draft.github.repo,'');
  assert.equal(proposedProfile(draft,r.candidates[0]).github.dependencyField,'');
});
test('manual repo and path use actual default branch and avoid unrelated reads',async()=>{
  const d=structuredClone(draft);d.github.repo=repo.repo;d.github.path='other.json';
  const actions=[];
  const r=await searchProfile({draft:d,ids:[],request:async m=>{actions.push(m);return m.action==='repository'?repo:[schema];}});
  assert.deepEqual(actions.map(m=>m.action),['repository','schema']);
  assert.equal(actions[1].branch,'trunk');assert.equal(r.candidates.length,1);
});
test('cancel after one awaited request stops subsequent reads',async()=>{
  let active=true,calls=0;
  await assert.rejects(searchProfile({draft,hint:'AudioExample',prefix:'AU',active:()=>active,request:async()=>{calls++;active=false;return {repositories:[repo],more:true};}}),/CANCELLED/);
  assert.equal(calls,1);
});
test('rate limit stops scanning rather than hiding as malformed file',async()=>{
  let calls=0;
  await assert.rejects(searchProfile({draft,hint:'AudioExample',prefix:'AU',request:async m=>{
    calls++;
    if(m.action==='repositories')return {repositories:[repo],more:false};
    if(m.action==='paths')return {paths:['queue.json','other.json']};
    throw Error('HTTP 429: GitHub rate limit');
  }}),/rate limit/);
  assert.equal(calls,3);
});

test('when names do not match, inspect accessible repositories using observed IDs',async()=>{
  const historical={repo:'fictional/LegacyProduct',name:'LegacyProduct',branch:'trunk'};
  const r=await searchProfile({draft,ids:['AU-005'],hint:'AudioExample',prefix:'AU',request:async m=>{
    if(m.action==='repositories')return {repositories:[historical],more:false};
    if(m.action==='paths')return {paths:['queue.json']};
    return [schema];
  }});
  assert.deepEqual(r.scanned,[historical.repo]);assert.equal(r.candidates[0].repo,historical.repo);
});
test('404 and malformed JSON remain visible while other candidates can be validated',async()=>{
  const r=await searchProfile({draft,ids:['AU-005'],hint:'AudioExample',prefix:'AU',request:async m=>{
    if(m.action==='repositories')return {repositories:[repo],more:false};
    if(m.action==='paths')return {paths:['missing.json','invalid.json','board.json'],incomplete:true};
    if(m.path==='missing.json')throw Error('HTTP 404');
    if(m.path==='invalid.json')throw Error('Malformed JSON');
    return [schema];
  }});
  assert.equal(r.incomplete,true);assert.equal(r.candidates.length,1);assert.equal(r.errors.length,2);
});

test('verified optional mappings resolve independently of genuinely ambiguous fields',()=>{
  const canonical={...schema,roleFields:['role','role_name'],preferredRoleField:'role'};
  assert.deepEqual(discoveryMappings(canonical),{dependency:'deps',role:'role',issue:'ticket'});
  assert.deepEqual(discoveryMappings({...schema,roleFields:['agent','role'],issueFields:[]}),{dependency:'deps',role:'',issue:''});
  assert.equal(discoveryMappings({...canonical,preferredRoleField:'nonexistent'}).role,'');
});

test('one surviving schema after a failed JSON read is not a complete result',async()=>{
  const r=await searchProfile({draft,ids:['AU-005'],hint:'AudioExample',prefix:'AU',request:async m=>{
    if(m.action==='repositories')return {repositories:[repo],more:false};
    if(m.action==='paths')return {paths:['queue.json','work/board.json'],incomplete:false};
    if(m.path==='queue.json')throw Error('HTTP 404: Check path and access');
    return [schema];
  }});
  assert.equal(r.incomplete,true);
  assert.equal(r.candidates.length,1);
  assert.equal(r.errors.length,1);
  assert.equal(r.candidates[0].path,'work/board.json');
});
test('failed repository tree leaves surviving results incomplete',async()=>{
  const r=await searchProfile({draft,ids:['AU-005'],hint:'AudioExample',prefix:'AU',request:async m=>{
    if(m.action==='repositories')return {repositories:[repo,alternative],more:false};
    if(m.action==='paths'){
      if(m.repo===alternative.repo)throw Error('HTTP 404');
      return {paths:['queue.json'],incomplete:false};
    }
    return [schema];
  }});
  assert.equal(r.incomplete,true);assert.equal(r.candidates.length,1);assert.equal(r.errors.length,1);
});
