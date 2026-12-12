import test from 'node:test';
import assert from 'node:assert/strict';
import {createCloudBridge} from '../cloud-bridge.js';
import {createLocalSyncAdapter,applyResolvedSyncState} from '../cloud-local-transaction.js';
import {projectCloudConfiguration} from '../cloud-configuration.js';
import {prepareCloudRestore} from '../cloud-restore.js';
import {createDriveAccount,DRIVE_SCOPE,DRIVE_ORIGIN} from '../drive-account.js';

function setup(){
  let state={profiles:[],language:'sk',theme:'system',token:'SYNTHETIC_OWN',agents:[],history:[],autoSync:false},writes=0,person='first',files=new Map();
  const response=data=>({ok:true,status:200,json:async()=>structuredClone(data)});
  const account=createDriveAccount({
    manifest:{oauth2:{client_id:'fictional-client',scopes:[DRIVE_SCOPE]},permissions:['identity'],host_permissions:[DRIVE_ORIGIN]},
    permissions:{contains:async()=>true},
    identity:{getAuthToken:async()=>({token:'synthetic-'+person,grantedScopes:[DRIVE_SCOPE]}),removeCachedAuthToken:async()=>{}},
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
  const bridge=createCloudBridge({account,readState:async()=>state,commitState:async(expected,next)=>{assert.equal(expected,state);state=next;writes++;},
    createSyncAdapter:(accountId,selection)=>createLocalSyncAdapter({accountId,
      project:state=>projectCloudConfiguration(state,selection),
      applyPayload:(state,payload)=>applyResolvedSyncState({state,payload,prepareRestore:prepareCloudRestore}),
      transaction:fn=>fn(state,async next=>{state=next;writes++;})})});
  return {call:(type,rest={})=>bridge.dispatch({type,...rest}),get state(){return state;},get writes(){return writes;},change:patch=>{state={...state,...patch};},switchPerson:p=>{person=p;},settingsChanged:()=>bridge.settingsChanged(),fileCount:()=>[...files.values()].flat().length};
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
