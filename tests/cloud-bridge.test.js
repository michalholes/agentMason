import test from 'node:test';
import assert from 'node:assert/strict';
import {createCloudBridge} from '../cloud-bridge.js';
import {createCloudAccountSession} from '../cloud-account-session.js';
import {createRememberedPasswordStore} from '../cloud-remembered-password.js';
import {createCloudUnlockStore} from '../cloud-unlock-store.js';
import {exportConfiguration} from '../portability.js';
import {createLocalSyncAdapter,applyResolvedSyncState} from '../cloud-local-transaction.js';
import {projectCloudConfiguration} from '../cloud-configuration.js';
import {prepareCloudRestore} from '../cloud-restore.js';
import {createDriveAccount,DRIVE_SCOPE,DRIVE_ORIGIN} from '../drive-account.js';

function fixtureStorage(){
  const data={};
  return {data,setAccessLevel:async()=>{},get:async k=>({[k]:structuredClone(data[k])}),
    set:async v=>{Object.assign(data,structuredClone(v));},remove:async k=>{delete data[k];}};
}
function setup({persist=false}={}){
  let state={profiles:[],language:'sk',theme:'system',token:'SYNTHETIC_OWN',agents:[],history:[],autoSync:false},writes=0,person='first',files=new Map(),revocations=0,authRequests=0;
  const response=data=>({ok:true,status:200,json:async()=>structuredClone(data)});
  const makeAccount=()=>createDriveAccount({
    manifest:{oauth2:{client_id:'fictional-client',scopes:[DRIVE_SCOPE]},permissions:['identity'],host_permissions:[DRIVE_ORIGIN]},
    permissions:{contains:async()=>true},
    identity:{getAuthToken:async()=>{authRequests++;return {token:'synthetic-'+person,grantedScopes:[DRIVE_SCOPE]};},removeCachedAuthToken:async()=>{revocations++;}},
    fetcher:async(url,options)=>{
      const user=options.headers.get('Authorization').split('synthetic-')[1],u=new URL(url);
      if(u.pathname.endsWith('/about'))return response({user:{permissionId:user,emailAddress:user+'@example.invalid'}});
      const own=files.get(user)||[];
      if(options.method==='POST'){
        const [metadata,envelope]=options.body.split('\r\n').filter(l=>l.startsWith('{')).map(JSON.parse);
        const id=user+'-'+(own.length+1);own.push({metadata:{...metadata,id},envelope});files.set(user,own);return response({id});
      }
      if(u.searchParams.get('alt')==='media')return response(own.find(f=>f.metadata.id===u.pathname.split('/').at(-1)).envelope);
      return response({files:own.map(f=>f.metadata)});
    }
  });
  const local=fixtureStorage(),session=fixtureStorage();
  const makeBridge=()=>createCloudBridge({account:makeAccount(),
    ...(persist?{accountSession:createCloudAccountSession(session,local),rememberedStore:createRememberedPasswordStore(local),unlockStore:createCloudUnlockStore(session)}:{}),readState:async()=>state,commitState:async(expected,next)=>{assert.equal(expected,state);state=next;writes++;},
    createSyncAdapter:(accountId,selection)=>createLocalSyncAdapter({accountId,
      project:state=>projectCloudConfiguration(state,selection),
      applyPayload:(state,payload)=>applyResolvedSyncState({state,payload,prepareRestore:prepareCloudRestore}),
      transaction:fn=>fn(state,async next=>{state=next;writes++;})})});
  let bridge=makeBridge();
  return {local,session,get revocations(){return revocations;},get authRequests(){return authRequests;},restartWorker:()=>{bridge=makeBridge();},
    restartBrowser:()=>{for(const k of Object.keys(session.data))delete session.data[k];bridge=makeBridge();},
    call:(type,rest={})=>bridge.dispatch({type,...rest}),get state(){return state;},get writes(){return writes;},change:patch=>{state={...state,...patch};},switchPerson:p=>{person=p;},settingsChanged:()=>bridge.settingsChanged(),fileCount:()=>[...files.values()].flat().length};
}
test('manual cloud worker bridge confirms account and requires preview before commit',async()=>{
  const s=setup();
  await assert.rejects(s.call('cloudList'),/confirm/);
  const a=await s.call('cloudBegin');
  assert.equal((await s.call('cloudStatus')).account,null);
  await assert.rejects(s.call('cloudExport',{password:'password'}),/confirm/);
  await s.call('cloudConfirm',{accountId:a.id});
  const exported=await s.call('cloudExport',{password:'password',selection:{githubToken:true}});
  assert.equal((await s.call('cloudList')).length,1);
  s.change({theme:'dark',token:'SYNTHETIC_LOCAL'});
  const p=await s.call('cloudPreview',{backupId:exported.id,password:'password',selection:{githubToken:true}});
  assert.equal(p.changes.optional.githubToken,'replace');
  assert.doesNotMatch(JSON.stringify(p),/SYNTHETIC/);
  assert.equal(s.writes,0);
  await s.call('cloudApply',{previewId:p.previewId});
  assert.equal(s.state.theme,'system');assert.equal(s.state.token,'SYNTHETIC_OWN');assert.equal(s.state.autoSync,false);assert.equal(s.writes,1);
});
test('account switch cancels the earlier restore and does not access the old account snapshots',async()=>{
  const s=setup(),a=await s.call('cloudBegin');
  await s.call('cloudConfirm',{accountId:a.id});
  const {id}=await s.call('cloudExport',{password:'password'});
  const p=await s.call('cloudPreview',{backupId:id,password:'password'});
  await s.call('cloudDisconnect');
  s.switchPerson('second');const b=await s.call('cloudBegin');
  await s.call('cloudConfirm',{accountId:b.id});
  assert.deepEqual(await s.call('cloudList'),[]);
  await assert.rejects(s.call('cloudApply',{previewId:p.previewId}),/expired/);
  await assert.rejects(s.call('cloudPreview',{backupId:id,password:'password'}),/not found/);
  assert.equal(s.writes,0);
});

test('automatic configuration sync is opt-in and uses the confirmed account session',async()=>{
  const s=setup();
  const a=await s.call('cloudBegin');
  await s.call('cloudConfirm',{accountId:a.id});
  s.settingsChanged();
  await s.call('cloudList');
  assert.equal(s.fileCount(),0);
  assert.equal((await s.call('cloudStatus')).automatic.enabled,false);
  const started=await s.call('cloudSyncEnable',{password:'password',selection:{}});
  assert.equal(started.status,'synchronized');
  assert.equal((await s.call('cloudStatus')).automatic.enabled,true);
  assert.equal(s.fileCount(),1);
  s.change({theme:'dark'});s.settingsChanged();s.settingsChanged();
  await s.call('cloudList');
  assert.equal(s.fileCount(),2);
  assert.equal(s.state.theme,'dark');
  const manual=await s.call('cloudSyncRun',{password:'',selection:{}});
  assert.equal(manual.status,'synchronized');
  assert.equal((await s.call('cloudStatus')).automatic.enabled,true);
  assert.doesNotMatch(JSON.stringify(await s.call('cloudStatus')),/password/);
  await s.call('cloudSyncDisable');
  s.change({language:'en'});s.settingsChanged();
  await s.call('cloudList');
  assert.equal(s.fileCount(),2);
  await s.call('cloudDisconnect');
  assert.equal((await s.call('cloudStatus')).automatic.enabled,false);
});

test('baseline: manual connection without session recovery is lost on worker recreation',async()=>{
  const s=setup();
  const a=await s.call('cloudBegin');
  await s.call('cloudConfirm',{accountId:a.id});
  const {id}=await s.call('cloudExport',{password:'fictional-password'});
  s.restartWorker();
  await assert.rejects(s.call('cloudPreview',{backupId:id,password:'fictional-password'}),/confirm/i);
  assert.equal(s.writes,0);
});
test('confirmed manual account survives worker recreation; default does not remember password or enable sync',async()=>{
  const s=setup({persist:true});
  const a=await s.call('cloudBegin');
  await s.call('cloudConfirm',{accountId:a.id});
  const {id}=await s.call('cloudExport',{password:'fictional-password'});
  s.restartWorker();
  const status=await s.call('cloudStatus');
  assert.equal(status.account.id,a.id);
  assert.equal(status.remembered,false);
  assert.equal(status.automatic.enabled,false);
  assert.doesNotMatch(JSON.stringify(s.session.data),/fictional-password/);
  const p=await s.call('cloudPreview',{backupId:id,password:'fictional-password'});
  assert.equal(s.writes,0);
  await s.call('cloudApply',{previewId:p.previewId});
  assert.equal(s.writes,1);
});
test('remembered password survives browser recreation but still requires explicit account confirmation',async()=>{
  const s=setup({persist:true});
  const a=await s.call('cloudBegin');
  await s.call('cloudConfirm',{accountId:a.id});
  const {id}=await s.call('cloudExport',{password:'fictional-password',remember:true});
  assert.equal((await s.call('cloudStatus')).remembered,true);
  s.restartBrowser();
  assert.equal((await s.call('cloudStatus')).account,null);
  await assert.rejects(s.call('cloudPreview',{backupId:id,password:''}),/confirm/i);
  const again=await s.call('cloudBegin');
  await s.call('cloudConfirm',{accountId:again.id});
  const status=await s.call('cloudStatus');
  assert.equal(status.remembered,true);assert.equal(status.automatic.enabled,false);
  assert.doesNotMatch(JSON.stringify(status),/fictional-password/);
  assert.doesNotMatch(JSON.stringify(exportConfiguration({...s.state,...s.local.data})),/fictional-password|RememberedBackupPassword/);
  await assert.rejects(s.call('cloudPreview',{backupId:id,password:'incorrect-password',remember:true}),/Incorrect password/);
  const preview=await s.call('cloudPreview',{backupId:id,password:''});
  await s.call('cloudCancel');
  await assert.rejects(s.call('cloudApply',{previewId:preview.previewId}),/expired/);
  await s.call('cloudExport',{password:''});
  const sync=await s.call('cloudSyncEnable',{password:''});
  assert.equal(sync.status,'synchronized');
  assert.equal((await s.call('cloudStatus')).automatic.enabled,true);
  await s.call('cloudForgetPassword');
  assert.deepEqual(s.local.data,{});
  assert.equal((await s.call('cloudStatus')).automatic.enabled,false);
  assert.doesNotMatch(JSON.stringify(s.session.data),/fictional-password/);
  await assert.rejects(s.call('cloudPreview',{backupId:id,password:''}),/Password must contain/);
});
test('different confirmed account cannot access remembered password after browser restart',async()=>{
  const s=setup({persist:true});
  const a=await s.call('cloudBegin');await s.call('cloudConfirm',{accountId:a.id});
  await s.call('cloudExport',{password:'fictional-password',remember:true});
  s.restartBrowser();s.switchPerson('second');
  const b=await s.call('cloudBegin');await s.call('cloudConfirm',{accountId:b.id});
  assert.equal((await s.call('cloudStatus')).remembered,false);
  assert.deepEqual(s.local.data,{});
  await assert.rejects(s.call('cloudExport',{password:''}),/Password must contain/);
});

test('cancel immediately after dispatch invalidates queued preview and prevents remembering',async()=>{
  const s=setup({persist:true});
  const a=await s.call('cloudBegin');await s.call('cloudConfirm',{accountId:a.id});
  const {id}=await s.call('cloudExport',{password:'fictional-password'});
  const attempt=s.call('cloudPreview',{backupId:id,password:'fictional-password',remember:true});
  await s.call('cloudCancel');
  await assert.rejects(attempt,/cancelled/);
  assert.equal((await s.call('cloudStatus')).remembered,false);
  assert.equal(s.writes,0);
});
test('failed new preview invalidates prior successful preview',async()=>{
  const s=setup({persist:true});
  const a=await s.call('cloudBegin');await s.call('cloudConfirm',{accountId:a.id});
  const {id}=await s.call('cloudExport',{password:'fictional-password'});
  const p=await s.call('cloudPreview',{backupId:id,password:'fictional-password'});
  await assert.rejects(s.call('cloudPreview',{backupId:id,password:'short'}),/Password must contain/);
  await assert.rejects(s.call('cloudApply',{previewId:p.previewId}),/expired/);
  assert.equal(s.writes,0);
});

test('failed local password save reports a warning without misreporting successful export or preview',async()=>{
  const s=setup({persist:true}),a=await s.call('cloudBegin');
  await s.call('cloudConfirm',{accountId:a.id});
  s.local.set=async()=>{throw Error('synthetic storage failure');};
  const exported=await s.call('cloudExport',{password:'fictional-password',remember:true});
  assert.equal(exported.credentialWarning,true);
  assert.equal(s.fileCount(),1);
  assert.equal((await s.call('cloudStatus')).remembered,false);
  const p=await s.call('cloudPreview',{backupId:exported.id,password:'fictional-password',remember:true});
  assert.equal(p.credentialWarning,true);
  assert.equal(s.writes,0);
  await s.call('cloudApply',{previewId:p.previewId});
  assert.equal(s.writes,1);
});
test('failed forget still attempts clearing both stores; retry clears remaining credential',async()=>{
  const s=setup({persist:true}),a=await s.call('cloudBegin');
  await s.call('cloudConfirm',{accountId:a.id});
  await s.call('cloudExport',{password:'fictional-password',remember:true});
  const remove=s.local.remove;
  s.local.remove=async()=>{throw Error('synthetic removal failure');};
  await assert.rejects(s.call('cloudForgetPassword'),/removal failed/);
  assert.equal((await s.call('cloudStatus')).remembered,true);
  assert.equal((await s.call('cloudStatus')).automatic.enabled,false);
  s.local.remove=remove;
  await s.call('cloudForgetPassword');
  assert.equal((await s.call('cloudStatus')).remembered,false);
});

test('local password can be forgotten after restart without authorizing any account',async()=>{
  const s=setup({persist:true}),a=await s.call('cloudBegin');
  await s.call('cloudConfirm',{accountId:a.id});
  await s.call('cloudExport',{password:'fictional-password',remember:true});
  s.restartBrowser();
  const status=await s.call('cloudStatus');
  assert.equal(status.account,null);
  assert.equal(status.remembered,false);
  assert.equal(status.localPasswordSaved,true);
  const auth=s.authRequests;
  await s.call('cloudForgetPassword');
  assert.equal(s.authRequests,auth);
  assert.equal((await s.call('cloudStatus')).localPasswordSaved,false);
  assert.deepEqual(s.local.data,{});
});
test('failed confirmation session write rolls back account and allows explicit retry',async()=>{
  const s=setup({persist:true}),a=await s.call('cloudBegin');
  const save=s.session.set;
  s.session.set=async()=>{throw Error('synthetic session write failure');};
  await assert.rejects(s.call('cloudConfirm',{accountId:a.id}),/confirmation storage failed/);
  const status=await s.call('cloudStatus');
  assert.equal(status.account,null);assert.equal(status.candidate,null);
  assert.equal(s.revocations,1);
  assert.deepEqual(s.session.data,{});
  await assert.rejects(s.call('cloudList'),/confirm/i);
  s.session.set=save;
  const again=await s.call('cloudBegin');
  await s.call('cloudConfirm',{accountId:again.id});
  assert.equal((await s.call('cloudStatus')).account.id,again.id);
  assert.deepEqual(await s.call('cloudList'),[]);
});
test('failed local credential removal cannot prevent grant and session cleanup during disconnect',async()=>{
  const s=setup({persist:true}),a=await s.call('cloudBegin');
  await s.call('cloudConfirm',{accountId:a.id});
  await s.call('cloudExport',{password:'fictional-password',remember:true});
  const remove=s.local.remove;
  s.local.remove=async()=>{throw Error('synthetic local remove failure');};
  await assert.rejects(s.call('cloudDisconnect'),/Local password removal failed/);
  const status=await s.call('cloudStatus');
  assert.equal(status.account,null);assert.equal(status.localPasswordSaved,true);
  assert.equal(s.revocations,1);assert.deepEqual(s.session.data,{});
  await assert.rejects(s.call('cloudList'),/confirm/i);
  s.local.remove=remove;
  await s.call('cloudForgetPassword');
  assert.equal((await s.call('cloudStatus')).localPasswordSaved,false);
});
test('disconnect independently attempts local credential and grant removal if session cleanup fails',async()=>{
  const s=setup({persist:true}),a=await s.call('cloudBegin');
  await s.call('cloudConfirm',{accountId:a.id});
  await s.call('cloudExport',{password:'fictional-password',remember:true});
  const remove=s.session.remove;
  s.session.remove=async()=>{throw Error('synthetic session cleanup failure');};
  await assert.rejects(s.call('cloudDisconnect'),/disconnect cleanup failed/);
  const status=await s.call('cloudStatus');
  assert.equal(status.account,null);assert.equal(status.cleanupRequired,true);
  assert.equal(s.revocations,1);assert.deepEqual(s.local.data,{});
  s.session.remove=remove;
  await s.call('cloudDisconnect');
  assert.equal((await s.call('cloudStatus')).cleanupRequired,false);
  assert.deepEqual(s.session.data,{});
});

test('failed disconnect session cleanup survives worker recreation without restoring account',async()=>{
  const s=setup({persist:true}),a=await s.call('cloudBegin');
  await s.call('cloudConfirm',{accountId:a.id});
  const remove=s.session.remove;
  s.session.remove=async()=>{throw Error('synthetic session removal failure');};
  await assert.rejects(s.call('cloudDisconnect'),/disconnect cleanup failed/);
  assert.equal((await s.call('cloudStatus')).cleanupRequired,true);
  s.session.remove=remove;
  const auth=s.authRequests;
  s.restartWorker();
  const status=await s.call('cloudStatus');
  assert.equal(status.account,null);
  assert.equal(status.cleanupRequired,true);
  assert.equal(status.automatic.enabled,false);
  assert.equal(s.authRequests,auth);
  await assert.rejects(s.call('cloudList'),/confirm/i);
  await s.call('cloudDisconnect');
  assert.equal((await s.call('cloudStatus')).cleanupRequired,false);
  assert.deepEqual(s.session.data,{});
  s.restartWorker();
  assert.equal((await s.call('cloudStatus')).account,null);
  assert.equal(s.authRequests,auth);
  const next=await s.call('cloudBegin');
  await s.call('cloudConfirm',{accountId:next.id});
  assert.equal((await s.call('cloudStatus')).account.id,next.id);
});

test('failed disconnect cannot resurrect automatic unlock even when both old session records survive',async()=>{
  const s=setup({persist:true}),a=await s.call('cloudBegin');
  await s.call('cloudConfirm',{accountId:a.id});
  const result=await s.call('cloudSyncEnable',{password:'fictional-password'});
  assert.equal(result.status,'synchronized');
  assert.equal((await s.call('cloudStatus')).automatic.enabled,true);
  const remove=s.session.remove;
  s.session.remove=async()=>{throw Error('synthetic session removal failure');};
  await assert.rejects(s.call('cloudDisconnect'),/disconnect cleanup failed/);
  assert.match(JSON.stringify(s.session.data),/fictional-password/);
  s.session.remove=remove;
  const auth=s.authRequests,files=s.fileCount();
  s.restartWorker();
  s.settingsChanged();
  const status=await s.call('cloudStatus');
  assert.equal(status.account,null);
  assert.equal(status.cleanupRequired,true);
  assert.equal(status.automatic.enabled,false);
  assert.equal(s.authRequests,auth);
  assert.equal(s.fileCount(),files);
  await s.call('cloudDisconnect');
  assert.deepEqual(s.session.data,{});
  s.restartWorker();
  assert.equal((await s.call('cloudStatus')).automatic.enabled,false);
  assert.equal(s.authRequests,auth);
});

test('local fallback preserves cleanup marker when session writes and removals fail',async()=>{
  const s=setup({persist:true}),a=await s.call('cloudBegin');
  await s.call('cloudConfirm',{accountId:a.id});
  const {set,remove}=s.session;
  s.session.set=async()=>{throw Error('synthetic session write failure');};
  s.session.remove=async()=>{throw Error('synthetic session removal failure');};
  await assert.rejects(s.call('cloudDisconnect'),/disconnect cleanup failed/);
  assert.equal(s.local.data.agentmasonDriveCleanupPending,true);
  assert.equal((await s.call('cloudStatus')).cleanupPersistenceUnavailable,false);
  s.session.set=set;s.session.remove=remove;
  const auth=s.authRequests;
  s.restartWorker();
  const status=await s.call('cloudStatus');
  assert.equal(status.account,null);
  assert.equal(status.cleanupRequired,true);
  assert.equal(s.authRequests,auth);
  await s.call('cloudDisconnect');
  assert.deepEqual(s.session.data,{});
  assert.deepEqual(s.local.data,{});
});

test('complete marker write failure is explicitly reported if old session removal also fails',async()=>{
  const s=setup({persist:true}),a=await s.call('cloudBegin');
  await s.call('cloudConfirm',{accountId:a.id});
  const original={sessionSet:s.session.set,sessionRemove:s.session.remove,localSet:s.local.set};
  const fail=async()=>{throw Error('synthetic unavailable storage write');};
  s.session.set=fail;s.session.remove=fail;s.local.set=fail;
  await assert.rejects(s.call('cloudDisconnect'),/cleanup could not be persisted/);
  const status=await s.call('cloudStatus');
  assert.equal(status.account,null);
  assert.equal(status.cleanupRequired,true);
  assert.equal(status.cleanupPersistenceUnavailable,true);
  s.session.set=original.sessionSet;s.session.remove=original.sessionRemove;s.local.set=original.localSet;
  await s.call('cloudDisconnect');
  assert.equal((await s.call('cloudStatus')).cleanupRequired,false);
  assert.deepEqual(s.session.data,{});
});

test('unreadable cleanup marker prevents any automatic resume until explicit cleanup retry',async()=>{
  const s=setup({persist:true}),a=await s.call('cloudBegin');
  await s.call('cloudConfirm',{accountId:a.id});
  const get=s.local.get;
  s.local.get=async()=>{throw Error('synthetic local read failure');};
  const auth=s.authRequests;
  s.restartWorker();
  const status=await s.call('cloudStatus');
  assert.equal(status.account,null);
  assert.equal(status.cleanupRequired,true);
  assert.equal(status.cleanupPersistenceUnavailable,true);
  assert.equal(s.authRequests,auth);
  s.local.get=get;
  await s.call('cloudDisconnect');
  assert.deepEqual(s.session.data,{});
  assert.equal((await s.call('cloudStatus')).cleanupRequired,false);
});
