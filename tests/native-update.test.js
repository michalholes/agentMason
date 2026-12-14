import test from 'node:test';
import assert from 'node:assert/strict';
import {nativeRequest,nativeAvailable,buildMatches,NATIVE_HOST,NativeUpdateError} from '../native-update.js';
import {installedBuild} from '../version-check.js';
const a='a'.repeat(40),b='b'.repeat(40);
const installed={version:'0.3.14',commit:a};
const approval='https://github.com/michalholes/agentMason/issues/999';
const offer={kind:'test',version:'0.3.14',commit:b,approval};
function fixture(response,{granted=true,allow=true,declared=true}={}){
  const messages=[],permissions=[];
  return {messages,permissions,api:{
    runtime:{getManifest:()=>({optional_permissions:declared?['nativeMessaging']:[]}),sendNativeMessage:async(host,message)=>{messages.push({host,message});return response;}},
    permissions:{contains:async p=>{permissions.push(['contains',p]);return granted;},request:async p=>{permissions.push(['request',p]);if(allow)granted=true;return allow;}}
  }};
}
test('native status explicitly requests only approved optional permission',async()=>{
  const f=fixture({status:'ready',...installed,canRollback:true},{granted:false});
  assert.equal((await nativeRequest(f.api,'status',installed)).canRollback,true);
  assert.deepEqual(f.permissions,[['contains',{permissions:['nativeMessaging']}],['request',{permissions:['nativeMessaging']}],['contains',{permissions:['nativeMessaging']}]]);
  assert.deepEqual(f.messages,[{host:NATIVE_HOST,message:{protocol:1,action:'status'}}]);
});
test('native installation sends fixed channel and exact candidate, not paths or commands',async()=>{
  const f=fixture({status:'filesInstalled',version:'0.3.14',commit:b,reloadRequired:true});
  assert.equal((await nativeRequest(f.api,'install',installed,offer)).commit,b);
  assert.deepEqual(f.messages,[{host:NATIVE_HOST,message:{protocol:1,action:'install',installedVersion:'0.3.14',installedCommit:a,kind:'test',version:'0.3.14',commit:b,approval}}]);
});
test('denied or undeclared permission does not contact host',async()=>{
  for(const options of [{granted:false,allow:false},{declared:false}]){
    const f=fixture({},options);await assert.rejects(nativeRequest(f.api,'status',installed),/permission/i);assert.equal(f.messages.length,0);
  }
  assert.equal(nativeAvailable({permissions:['nativeMessaging']}),true);
  assert.equal(nativeAvailable({}),false);
});
test('unverified installation outcomes cannot be presented as installed',async()=>{
  for(const result of [null,{status:'error',message:'fixture error'},{status:'filesInstalled',version:'0.3.14',commit:a,reloadRequired:true},{status:'filesInstalled',version:'0.3.14',commit:b,reloadRequired:false}]){
    const f=fixture(result);await assert.rejects(nativeRequest(f.api,'install',installed,offer));
  }
});
test('rollback and explicit status distinguish running and on-disk builds',async()=>{
  const f=fixture({status:'filesRolledBack',version:'0.3.14',commit:null,reloadRequired:true});
  const result=await nativeRequest(f.api,'rollback',installed);
  assert.equal(buildMatches(installed,result),false);
  assert.equal(buildMatches({version:'0.3.14',commit:null},result),true);
  const stable=installedBuild({version:'0.4.0',version_name:'0.4.0 (stable '+b+')'});
  assert.deepEqual(stable,{version:'0.4.0',commit:b});
});
test('malformed candidate and status are rejected',async()=>{
  const f=fixture({status:'ready',version:null,commit:null,canRollback:false});
  await assert.rejects(nativeRequest(f.api,'install',installed,{...offer,commit:'main'}));
  assert.equal(f.messages.length,0);
  await assert.rejects(nativeRequest(f.api,'status',installed));
});

test('granted but missing binding directs the user to a fresh dashboard without calling a host',async()=>{
  for(const granted of [false,true]){
    const f=fixture({},{granted});
    delete f.api.runtime.sendNativeMessage;
    await assert.rejects(nativeRequest(f.api,'status',installed),error=>error instanceof NativeUpdateError&&error.code==='BINDING_UNAVAILABLE'&&/Ctrl\+R/.test(error.message));
    assert.equal(f.messages.length,0);
    assert.equal(f.permissions.filter(([kind])=>kind==='request').length,granted?0:1);
  }
});
test('grant response without an active permission is distinct from missing binding',async()=>{
  const f=fixture({},{granted:false});
  f.api.permissions.contains=async()=>false;
  f.api.permissions.request=async()=>true;
  await assert.rejects(nativeRequest(f.api,'status',installed),{code:'PERMISSION_NOT_ACTIVE'});
  assert.equal(f.messages.length,0);
});
test('browser host errors are classified without retries and preserve the original diagnostic',async()=>{
  for(const [detail,code] of [
    ['Specified native messaging host not found.','HOST_NOT_FOUND'],
    ['Access to the specified native messaging host is forbidden.','HOST_FORBIDDEN'],
    ['Failed to start native messaging host.','HOST_START_FAILED'],
    ['Native host has exited.','HOST_COMMUNICATION_FAILED'],
    ['Unexpected failure','HOST_COMMUNICATION_FAILED']
  ]){
    const f=fixture({});let calls=0;
    f.api.runtime.sendNativeMessage=async()=>{calls++;throw Error(detail);};
    await assert.rejects(nativeRequest(f.api,'install',installed,offer),error=>error.code===code&&error.message.includes(detail));
    assert.equal(calls,1);
  }
});
test('permission API failure is distinct and never calls host',async()=>{
  const f=fixture({});f.api.permissions.contains=async()=>{throw Error('fixture permission check failed');};
  await assert.rejects(nativeRequest(f.api,'status',installed),{code:'PERMISSION_CHECK_FAILED'});
  assert.equal(f.messages.length,0);
  delete f.api.permissions;
  await assert.rejects(nativeRequest(f.api,'status',installed),{code:'PERMISSION_API_UNAVAILABLE'});
});
