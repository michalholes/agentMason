import test from 'node:test';
import assert from 'node:assert/strict';
import {manualDriveWorkflow} from '../drive-workflow.js';
import {manualDriveBackups} from '../drive-backups.js';
import {PROFILE_TEMPLATE} from '../profiles.js';

function setup(){
  let state={profiles:[{...structuredClone(PROFILE_TEMPLATE),id:'fictional',name:'Example',github:{...structuredClone(PROFILE_TEMPLATE.github),repo:'example/project',path:'queue.json'}}],language:'sk',theme:'system',token:'SYNTHETIC_OWN_TOKEN',agents:[{id:'unchanged'}],history:[],autoSync:false};
  const files=new Map();let writes=0,failDownload=false;
  const response=data=>({ok:true,status:200,json:async()=>structuredClone(data)});
  const transport=async(url,opts)=>{
    const u=new URL(url);
    if(opts.method==='POST'){
      const jsonLines=opts.body.split('\r\n').filter(x=>x.startsWith('{')).map(JSON.parse);
      const id='snapshot-'+(files.size+1);
      files.set(id,{metadata:{...jsonLines[0],id},envelope:jsonLines[1]});
      return response({id});
    }
    if(u.searchParams.get('alt')==='media'){
      if(failDownload)return {ok:false,status:503};
      return response(files.get(u.pathname.split('/').at(-1)).envelope);
    }
    return response({files:[...files.values()].map(f=>f.metadata)});
  };
  const flow=manualDriveWorkflow({
    drive:manualDriveBackups(transport),readState:async()=>state,
    commitState:async(expected,next)=>{assert.equal(state,expected);state=next;writes++;}
  });
  return {flow,files,get state(){return state;},get writes(){return writes;},change:patch=>{state={...state,...patch};},fail:()=>{failDownload=true;}};
}
test('manual cloud export and restore work with automatic sync disabled',async()=>{
  const s=setup();
  const result=await s.flow.exportBackup('password',true);
  assert.equal(s.state.autoSync,false);
  assert.equal(s.writes,0);
  assert.equal((await s.flow.list()).length,1);
  assert.doesNotMatch(JSON.stringify(s.files.get(result.id).envelope),/SYNTHETIC|example\/project/);
  s.change({theme:'dark',token:'LOCAL_SYNTHETIC'});
  const preview=await s.flow.preview(result.id,'password');
  assert.equal(preview.changes.credential,'replace');
  assert.doesNotMatch(JSON.stringify(preview),/SYNTHETIC/);
  assert.equal(s.state.theme,'dark');
  assert.equal(s.writes,0);
  await s.flow.apply(preview.previewId);
  assert.equal(s.state.theme,'system');
  assert.equal(s.state.token,'LOCAL_SYNTHETIC');
  assert.equal(s.state.autoSync,false);
  assert.deepEqual(s.state.agents,[{id:'unchanged'}]);
  assert.equal(s.writes,1);
  await assert.rejects(s.flow.apply(preview.previewId),/expired/);
});
test('failed password, failed download, cancellation and stale preview never write',async()=>{
  const s=setup(),result=await s.flow.exportBackup('password');
  s.change({theme:'dark'});
  await assert.rejects(s.flow.preview(result.id,'incorrect'),/Incorrect password/);
  let p=await s.flow.preview(result.id,'password');
  s.flow.cancel();
  await assert.rejects(s.flow.apply(p.previewId),/expired/);
  p=await s.flow.preview(result.id,'password');
  s.change({language:'en'});
  await assert.rejects(s.flow.apply(p.previewId),/preview again/);
  s.fail();
  await assert.rejects(s.flow.preview(result.id,'password'),/503/);
  assert.equal(s.writes,0);
  assert.equal(s.state.theme,'dark');
  assert.equal(s.state.language,'en');
});
test('cancellation while download is pending invalidates its eventual preview',async()=>{
  const s=setup();
  const {id}=await s.flow.exportBackup('password');
  const envelope=s.files.get(id).envelope;
  let release;
  const wait=new Promise(resolve=>{release=resolve;});
  let writes=0;
  const flow=manualDriveWorkflow({drive:{importBackup:()=>wait},readState:async()=>s.state,commitState:async()=>{writes++;}});
  const attempt=flow.preview(id,'password');
  flow.cancel();release(envelope);
  await assert.rejects(attempt,/cancelled/);
  assert.equal(writes,0);
});

test('cloud category snapshots use the same manual Drive workflow and require selection in preview',async()=>{
  const s=setup();
  const result=await s.flow.exportCloudBackup('password',{githubToken:true,history:true});
  s.change({theme:'dark',token:'LOCAL_SYNTHETIC',history:[{at:50,agent:'Local',packageId:'EX-001',event:'START'}]});
  const first=await s.flow.preview(result.id,'password');
  assert.equal(first.format,'cloud');
  assert.equal(first.available.optional.githubToken,'included');
  assert.equal(first.available.optional.history,0);
  assert.deepEqual(first.changes.optional,{});
  assert.equal(s.writes,0);
  const selected=await s.flow.preview(result.id,'password',{githubToken:true,history:true});
  assert.equal(selected.changes.optional.githubToken,'replace');
  assert.doesNotMatch(JSON.stringify(selected),/SYNTHETIC/);
  await assert.rejects(s.flow.apply(first.previewId),/expired/);
  await s.flow.apply(selected.previewId);
  assert.equal(s.state.token,'SYNTHETIC_OWN_TOKEN');
  assert.equal(s.state.theme,'system');
  assert.equal(s.state.history.length,1);
  assert.equal(s.state.autoSync,false);
  assert.equal(s.writes,1);
});
