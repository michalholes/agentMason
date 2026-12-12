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

function renewalFixture({differentAccount=false,failRenewal=false,rejectFresh=false}={}){
  const calls=[],removed=[];
  let issued=0,mode='ok';
  const identity={
    getAuthToken:async options=>{
      calls.push({auth:options});
      if(issued&&failRenewal)throw Error('Consent required');
      return {token:'synthetic-'+ ++issued,grantedScopes:[DRIVE_SCOPE]};
    },
    removeCachedAuthToken:async({token})=>{removed.push(token);}
  };
  const fetcher=async(url,options)=>{
    const token=options.headers.get('Authorization'),about=new URL(url).pathname.endsWith('/about');
    calls.push({url,token,method:options.method,body:options.body});
    if(about)return {ok:true,status:200,json:async()=>({user:{
      permissionId:differentAccount&&token==='Bearer synthetic-2'?'other':'fictional',
      emailAddress:'test@example.invalid'
    }})};
    if(mode==='network')throw Error('Synthetic network error');
    const status=mode==='forbidden'?403:mode==='expired'&&(token==='Bearer synthetic-1'||rejectFresh)?401:200;
    return {ok:status===200,status};
  };
  const account=createDriveAccount({identity,manifest:{oauth2:{client_id:'fictional-client',scopes:[DRIVE_SCOPE]},permissions:['identity'],optional_host_permissions:[DRIVE_ORIGIN]},permissions:{contains:async()=>true},fetcher});
  return {account,calls,removed,setMode:value=>{mode=value;}};
}
const listUrl='https://www.googleapis.com/drive/v3/files?spaces=appDataFolder';
const dataRequests=s=>s.calls.filter(c=>c.url&&!new URL(c.url).pathname.endsWith('/about'));
test('expired Drive token is renewed noninteractively and original request retried once on the same account',async()=>{
  const s=renewalFixture(),candidate=await s.account.begin();
  s.account.confirm(candidate.id);
  s.setMode('expired');
  const response=await s.account.authorizedFetch(listUrl,{method:'GET'});
  assert.equal(response.status,200);
  assert.deepEqual(s.removed,['synthetic-1']);
  assert.deepEqual(s.calls.filter(c=>c.auth).map(c=>c.auth.interactive),[true,false]);
  assert.deepEqual(dataRequests(s).map(c=>c.token),['Bearer synthetic-1','Bearer synthetic-2']);
  assert.equal(s.account.status().account.id,'fictional');
  assert.doesNotMatch(JSON.stringify(s.account.status()),/synthetic-/);
});
test('failed or mismatched renewal never retries the data request on another account',async()=>{
  for(const options of [{differentAccount:true},{failRenewal:true}]){
    const s=renewalFixture(options),candidate=await s.account.begin();
    s.account.confirm(candidate.id);s.setMode('expired');
    await assert.rejects(s.account.authorizedFetch(listUrl),/expired; reconnect/);
    assert.equal(s.account.status().account,null);
    assert.equal(dataRequests(s).length,1);
    await assert.rejects(s.account.authorizedFetch(listUrl),/Confirm/);
  }
});
test('second explicit 401 ends the session rather than retrying indefinitely',async()=>{
  const s=renewalFixture({rejectFresh:true}),candidate=await s.account.begin();
  s.account.confirm(candidate.id);s.setMode('expired');
  await assert.rejects(s.account.authorizedFetch(listUrl),/expired; reconnect/);
  assert.deepEqual(s.removed,['synthetic-1','synthetic-2']);
  assert.equal(s.account.status().account,null);
  assert.equal(dataRequests(s).length,2);
});
test('concurrent expired reads share one renewal and retain the confirmed account',async()=>{
  const s=renewalFixture(),candidate=await s.account.begin();
  s.account.confirm(candidate.id);s.setMode('expired');
  const results=await Promise.all([s.account.authorizedFetch(listUrl),s.account.authorizedFetch(listUrl)]);
  assert.deepEqual(results.map(r=>r.status),[200,200]);
  assert.equal(s.calls.filter(c=>c.auth).length,2);
  assert.deepEqual(s.removed,['synthetic-1']);
  assert.equal(s.account.status().account.id,'fictional');
});
test('HTTP 403 and ambiguous network write errors are not automatically replayed',async()=>{
  const s=renewalFixture(),candidate=await s.account.begin();
  s.account.confirm(candidate.id);
  const url='https://www.googleapis.com/upload/drive/v3/files';
  s.setMode('forbidden');
  assert.equal((await s.account.authorizedFetch(url,{method:'POST',body:'synthetic'})).status,403);
  s.setMode('network');
  await assert.rejects(s.account.authorizedFetch(url,{method:'POST',body:'synthetic'}),/network error/);
  assert.equal(dataRequests(s).length,2);
  assert.equal(s.removed.length,0);
  assert.equal(s.calls.filter(c=>c.auth).length,1);
});

test('explicit 401 during an upload retries the same body exactly once after account validation',async()=>{
  const s=renewalFixture(),candidate=await s.account.begin();
  s.account.confirm(candidate.id);s.setMode('expired');
  const url='https://www.googleapis.com/upload/drive/v3/files';
  assert.equal((await s.account.authorizedFetch(url,{method:'POST',body:'synthetic-encrypted-envelope'})).status,200);
  assert.deepEqual(dataRequests(s).map(c=>[c.method,c.body,c.token]),[
    ['POST','synthetic-encrypted-envelope','Bearer synthetic-1'],
    ['POST','synthetic-encrypted-envelope','Bearer synthetic-2']
  ]);
});
test('disconnect during renewal cannot restore authorization or retry a data request',async()=>{
  let beginRenewal,finishRenewal,issued=0,dataCalls=0;
  const started=new Promise(resolve=>{beginRenewal=resolve;});
  const waiting=new Promise(resolve=>{finishRenewal=resolve;});
  const identity={
    getAuthToken:async()=>{
      const index=++issued;
      if(index===2){beginRenewal();await waiting;}
      return {token:'synthetic-'+index,grantedScopes:[DRIVE_SCOPE]};
    },
    removeCachedAuthToken:async()=>{}
  };
  const fetcher=async url=>{
    if(new URL(url).pathname.endsWith('/about'))return {ok:true,status:200,json:async()=>({user:{permissionId:'fictional',emailAddress:'test@example.invalid'}})};
    dataCalls++;return {ok:false,status:401};
  };
  const account=createDriveAccount({identity,manifest:{oauth2:{client_id:'fictional-client',scopes:[DRIVE_SCOPE]},permissions:['identity'],optional_host_permissions:[DRIVE_ORIGIN]},permissions:{contains:async()=>true},fetcher});
  const candidate=await account.begin();account.confirm(candidate.id);
  const outcome=assert.rejects(account.authorizedFetch(listUrl),/expired; reconnect/);
  await started;await account.disconnect();finishRenewal();
  await outcome;
  assert.equal(account.status().account,null);
  assert.equal(dataCalls,1);
});
