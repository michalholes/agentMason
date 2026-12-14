import test from 'node:test';
import assert from 'node:assert/strict';
import {installedBuild,parseApprovedBuild,checkTestBuild,checkRelease,downloadCandidate,TEST_BUILD_API,RELEASE_API} from '../version-check.js';
const commit='a'.repeat(40),other='b'.repeat(40);
const approval='https://github.com/michalholes/agentMason/issues/999#issuecomment-123';
const record={schema:1,approved:{version:'0.3.14',commit,approval}};
const installed=installedBuild({version:'0.3.14',version_name:'0.3.14 (test '+other+')'});
const ok=data=>({ok:true,status:200,json:async()=>data});
const manifest={name:'AgentMason',manifest_version:3,version:'0.3.14'};
test('installed exact build is declared only by matching local version marker',()=>{
  assert.deepEqual(installed,{version:'0.3.14',commit:other});
  for(const name of [undefined,'0.3.13 (test '+other+')','0.3.14 (test abc)','0.3.14 (test '+other+')\n']){
    assert.deepEqual(installedBuild({version:'0.3.14',version_name:name}),{version:'0.3.14',commit:null});
  }
  assert.deepEqual(installedBuild(undefined),{version:null,commit:null});
});
test('same manifest version with different approved commit offers exact archive; no claim it is newer',()=>{
  const result=parseApprovedBuild(record,installed);
  assert.equal(result.status,'differentBuild');
  assert.equal(downloadCandidate('test',result).url,'https://github.com/michalholes/agentMason/archive/'+commit+'.zip');
  assert.equal(parseApprovedBuild(record,{version:'0.3.14',commit:null}).status,'unknownBuild');
  const same=parseApprovedBuild(record,{version:'0.3.14',commit});
  assert.equal(same.status,'sameBuild');
  assert.equal(downloadCandidate('test',same),null);
  assert.throws(()=>parseApprovedBuild(record,{version:'0.3.13',commit}),/mismatch/);
});
test('unapproved, missing and malformed catalogs cannot offer downloads',async()=>{
  assert.equal(parseApprovedBuild({schema:1,approved:null},installed).status,'noApproved');
  assert.equal((await checkTestBuild(installed,async()=>({ok:false,status:404}))).status,'catalogMissing');
  await assert.rejects(checkTestBuild(installed,async()=>({ok:false,status:403})),/403/);
  for(const bad of [{},{schema:2,approved:null},{schema:1,approved:{}},{schema:1,approved:{...record.approved,commit:'main'}},{schema:1,approved:{...record.approved,commit:commit+'\n'}},{schema:1,approved:{...record.approved,approval:'https://example.invalid/'}},{schema:1,approved:{...record.approved,approval:approval+'\n'}},{schema:1,approved:{...record.approved,version:'0.3.14\n'}}]){
    assert.throws(()=>parseApprovedBuild(bad,installed));
  }
  assert.equal(downloadCandidate('test',{status:'catalogMissing'}),null);
});
test('approved check reads fixed public catalog and exact commit manifest without credentials',async()=>{
  const urls=[];
  const result=await checkTestBuild(installed,async(url,options)=>{
    urls.push(url);
    assert.equal(options.credentials,'omit');assert.equal(options.method,'GET');assert.equal(options.redirect,'error');assert.equal(options.cache,'no-store');assert.equal(options.headers.Authorization,undefined);
    assert.equal(options.headers.Accept,'application/vnd.github.raw+json');
    return ok(url===TEST_BUILD_API?record:manifest);
  });
  assert.deepEqual(urls,[TEST_BUILD_API,'https://api.github.com/repos/michalholes/agentMason/contents/manifest.json?ref='+commit]);
  assert.equal(result.status,'differentBuild');
});
test('valid-looking but unavailable or mismatched approved commit fails verification',async()=>{
  for(const bad of [{...manifest,version:'0.3.15'},{...manifest,name:'Other'},{...manifest,manifest_version:2}]){
    await assert.rejects(checkTestBuild(installed,async(url)=>ok(url===TEST_BUILD_API?record:bad)),/mismatch/);
  }
  await assert.rejects(checkTestBuild(installed,async(url)=>url===TEST_BUILD_API?ok(record):({ok:false,status:404})),/404/);
});
test('stable check remains independent and uses fixed trusted source ZIP only for newer release',async()=>{
  const result=await checkRelease('0.3.14',async(url)=>{assert.equal(url,RELEASE_API);return ok({draft:false,prerelease:false,tag_name:'v0.4.0',zipball_url:'https://example.invalid/'});});
  assert.equal(downloadCandidate('stable',result).url,'https://github.com/michalholes/agentMason/archive/refs/tags/v0.4.0.zip');
  assert.equal(downloadCandidate('stable',{status:'current'}),null);
  assert.equal(downloadCandidate('stable',{status:'noRelease'}),null);
});
test('changing approval/version/commit invalidates previously offered download identity',()=>{
  const before=downloadCandidate('test',parseApprovedBuild(record,installed));
  for(const changed of [{...record.approved,approval:approval+'4'},{...record.approved,commit:'c'.repeat(40)},{...record.approved,version:'0.3.15'}]){
    assert.notEqual(downloadCandidate('test',parseApprovedBuild({schema:1,approved:changed},installed)).identity,before.identity);
  }
});
