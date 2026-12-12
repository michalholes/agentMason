import test from 'node:test';
import assert from 'node:assert/strict';
import {PROFILE_TEMPLATE,profile} from '../profiles.js';
import {fieldValues,editProfileFields,validateProfileFields} from '../profile-editor.js';
import {compareVersions,checkRelease,RELEASE_API} from '../version-check.js';
const example=()=>profile({...structuredClone(PROFILE_TEMPLATE),id:'synthetic',name:'Example',github:{...structuredClone(PROFILE_TEMPLATE.github),repo:'example/project',path:'queue.json'}});
test('graphical fields round-trip canonical profile without changing identity',()=>{
  const p=example();assert.deepEqual(validateProfileFields(p,fieldValues(p)),p);
  const updated=validateProfileFields(p,{...fieldValues(p),name:'Renamed','defaults.interval':'45','github.map.wait':'WAITING, PARTIAL'});
  assert.equal(updated.id,p.id);assert.equal(updated.name,'Renamed');assert.equal(updated.defaults.interval,45);assert.deepEqual(updated.github.map.wait,['WAITING','PARTIAL']);
});
test('graphical validation rejects malformed numeric inputs and invalid profile values',()=>{
  const p=example();
  for(const n of ['', 'NaN', '29', '30.5'])assert.throws(()=>editProfileFields(p,{'defaults.interval':n}));
  for(const values of [{pattern:'['},{'github.repo':'not-a-repository'},{'github.map.wait':'READY'}])assert.throws(()=>validateProfileFields(p,values));
});
test('versions compare numerically and reject non-release tags',()=>{
  assert.equal(compareVersions('v0.4.0','0.3.14'),1);
  assert.equal(compareVersions('0.3.9','0.3.14'),-1);
  assert.equal(compareVersions('v0.4.0','0.4.0.0'),0);
  assert.throws(()=>compareVersions('v0.4.0-rc.1','0.3.14'));
});
test('release check uses fixed public endpoint and no credentials; untrusted URLs ignored',async()=>{
  const result=await checkRelease('0.3.14',async(url,options)=>{
    assert.equal(url,RELEASE_API);assert.equal(options.method,'GET');assert.equal(options.credentials,'omit');assert.equal(options.redirect,'error');assert.equal(options.headers.Authorization,undefined);
    return {ok:true,status:200,json:async()=>({draft:false,prerelease:false,tag_name:'v0.4.0',html_url:'https://example.invalid/'})};
  });
  assert.equal(result.status,'available');assert.equal(result.url,'https://github.com/michalholes/agentMason/releases/tag/v0.4.0');
});
test('release check reports absent releases, errors, and current version',async()=>{
  assert.equal((await checkRelease('0.4.0',async()=>({ok:false,status:404}))).status,'noRelease');
  await assert.rejects(checkRelease('0.4.0',async()=>({ok:false,status:403})),/403/);
  const response={ok:true,status:200,json:async()=>({draft:false,prerelease:false,tag_name:'v0.4.0'})};
  assert.equal((await checkRelease('0.4.0',async()=>response)).status,'current');
  await assert.rejects(checkRelease('0.4.0',async()=>({ok:true,status:200,json:async()=>({draft:false,prerelease:true,tag_name:'v0.5.0'})})),/Unexpected/);
});
