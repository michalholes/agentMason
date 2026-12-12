import test from 'node:test';
import assert from 'node:assert/strict';
import {createDriveAccount,DRIVE_SCOPE,DRIVE_ORIGIN} from '../drive-account.js';

function setup({configured=true,scopes=[DRIVE_SCOPE],allowed=true}={}){
  const calls=[],removed=[];
  let expires=false;
  const manifest=configured?{oauth2:{client_id:'fictional-client',scopes:[DRIVE_SCOPE]},permissions:['identity'],optional_host_permissions:[DRIVE_ORIGIN]}:{};
  const identity={getAuthToken:async options=>{calls.push(options);return {token:'SYNTHETIC_ACCESS_TOKEN',grantedScopes:scopes};},removeCachedAuthToken:async({token})=>{removed.push(token);}};
  const permissions={contains:async()=>allowed};
  const fetcher=async(url,options)=>{
    calls.push({url,method:options.method,authorization:options.headers.get('Authorization'),redirect:options.redirect});
    return {ok:!expires,status:expires?401:200,json:async()=>({user:{permissionId:'fictional-account',emailAddress:'test@example.invalid',displayName:'Example'}})};
  };
  return {session:createDriveAccount({identity,manifest,permissions,fetcher}),calls,removed,expire:()=>{expires=true;}};
}
test('without configured OAuth or permission no auth or Drive calls occur',async()=>{
  for(const options of [{configured:false},{allowed:false}]){
    const s=setup(options);
    await assert.rejects(s.session.begin());
    assert.equal(s.calls.length,0);
  }
  const s=setup({scopes:[]});
  await assert.rejects(s.session.begin(),/scope was not granted/);
  assert.equal(s.calls.length,1);
});
test('candidate account needs explicit confirmation before access to snapshots',async()=>{
  const {session,calls}=setup();
  const url='https://www.googleapis.com/drive/v3/files?spaces=appDataFolder';
  await assert.rejects(session.authorizedFetch(url),/Confirm/);
  const account=await session.begin();
  assert.equal(account.email,'test@example.invalid');
  assert.equal(session.status().account,null);
  assert.doesNotMatch(JSON.stringify(session.status()),/SYNTHETIC_ACCESS_TOKEN/);
  assert.throws(()=>session.confirm('different'),/confirm/);
  await assert.rejects(session.authorizedFetch(url),/Confirm/);
  session.confirm(account.id);
  await session.authorizedFetch(url,{method:'GET'});
  assert.equal(calls[0].interactive,true);
  assert.deepEqual(calls[0].scopes,[DRIVE_SCOPE]);
  assert.match(calls[1].url,/\/about/);
  assert.equal(calls[2].redirect,'error');
  await assert.rejects(session.authorizedFetch('https://example.invalid/'),/Unexpected Drive endpoint/);
});
test('disconnect clears candidate/active and removes cached token; expired sessions require reconnect',async()=>{
  const s=setup(),a=await s.session.begin();
  s.session.confirm(a.id);
  s.expire();
  await assert.rejects(s.session.authorizedFetch('https://www.googleapis.com/drive/v3/files'),/expired/);
  assert.equal(s.session.status().account,null);
  const t=setup(),b=await t.session.begin();
  t.session.confirm(b.id);
  await t.session.disconnect();
  assert.equal(t.session.status().account,null);
  assert.equal(t.removed.length,1);
  await assert.rejects(t.session.authorizedFetch('https://www.googleapis.com/drive/v3/files'),/Confirm/);
});

test('noninteractive resume revalidates the previously confirmed account',async()=>{
  const s=setup();
  const a=await s.session.resume('fictional-account');
  assert.equal(a.id,'fictional-account');
  assert.equal(s.calls[0].interactive,false);
  assert.deepEqual(s.calls[0].scopes,[DRIVE_SCOPE]);
  assert.match(s.calls[1].url,/\/about/);
  assert.equal(s.session.status().candidate,null);
  assert.equal(s.session.status().account.id,'fictional-account');
  await assert.rejects(s.session.resume('different-account'),/account changed/);
  assert.equal(s.session.status().account,null);
  await assert.rejects(s.session.authorizedFetch('https://www.googleapis.com/drive/v3/files'),/Confirm/);
});
