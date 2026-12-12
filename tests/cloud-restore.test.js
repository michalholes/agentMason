import test from 'node:test';
import assert from 'node:assert/strict';
import {projectCloudConfiguration} from '../cloud-configuration.js';
import {prepareCloudRestore} from '../cloud-restore.js';

const makeAgent=(id,packageId='EX-001')=>({key:'https://chatgpt.com/c/'+id,url:'https://chatgpt.com/g/g-p-example/c/'+id,tabId:12,
  id,config:{name:'Example '+id,packageId,prompt:'Continue',github:{enabled:true,repo:'example/project',path:'queue.json'}},
  mode:'running',state:'SENDING',cycles:5,lastSent:1234,dispatch:{signalId:'SYNTHETIC_SIGNAL'}});
const event={at:100,agent:'Example',packageId:'EX-001',event:'START'};
const state=()=>({profiles:[],language:'sk',theme:'system',token:'SYNTHETIC_LOCAL',agents:[makeAgent('local')],history:[event],autoSync:false});
const remote=()=>({...state(),token:'SYNTHETIC_REMOTE',theme:'dark',agents:[makeAgent('local'),makeAgent('duplicate'),makeAgent('new','EX-002')],history:[{...event,at:200},event,event]});
const selection={githubToken:true,inventory:true,history:true,statistics:true};
test('cloud restore defaults to configuration only and leaves optional local data untouched',()=>{
  const local=state(),payload=projectCloudConfiguration(remote(),selection);
  const p=prepareCloudRestore(payload,local);
  assert.deepEqual(p.changes.optional,{});
  const result=p.apply(local);
  assert.equal(result.theme,'dark');
  assert.equal(result.token,local.token);
  assert.equal(result.agents,local.agents);
  assert.equal(result.history,local.history);
  assert.equal(Object.hasOwn(result,'restoredStatistics'),false);
});
test('explicit inventory restore keeps existing agents unchanged and adds stopped records only',()=>{
  const local=state(),payload=projectCloudConfiguration(remote(),selection);
  const p=prepareCloudRestore(payload,local,{inventory:true});
  assert.equal(p.changes.optional.inventory.add.length,1);
  assert.deepEqual(p.changes.optional.inventory.skipped.map(x=>x.reason),['existing-conversation','existing-package']);
  const result=p.apply(local,1000);
  assert.equal(result.agents.length,2);
  assert.equal(result.agents[0],local.agents[0]);
  const a=result.agents[1];
  assert.equal(a.key,'https://chatgpt.com/c/new');assert.equal(a.mode,'stopped');assert.equal(a.state,'STOPPED');
  assert.equal(a.tabId,null);assert.equal(a.cycles,0);assert.equal(a.dispatch,null);assert.deepEqual(a.consumedSignals,[]);
  assert.equal(result.autoSync,false);
  assert.equal(local.agents.length,1);
});
test('history merges event multiplicity; statistics remain separate from active counters',()=>{
  const local=state(),payload=projectCloudConfiguration(remote(),selection);
  const p=prepareCloudRestore(payload,local,{history:true,statistics:true});
  assert.equal(p.changes.optional.history.add,2);
  const advanced={...local,agents:[{...local.agents[0],cycles:6,lastSent:2000}]};
  const result=p.apply(advanced);
  assert.deepEqual(result.history.map(x=>x.at),[200,100,100]);
  assert.equal(result.agents,advanced.agents);assert.equal(result.agents[0].cycles,6);
  assert.equal(result.restoredStatistics.find(x=>x.key===advanced.agents[0].key).cycles,5);
});
test('credential change is previewed without values and stale preview cannot write',()=>{
  const local=state(),payload=projectCloudConfiguration(remote(),selection);
  const p=prepareCloudRestore(payload,local,{githubToken:true});
  assert.equal(p.changes.optional.githubToken,'replace');
  assert.doesNotMatch(JSON.stringify(p.changes),/SYNTHETIC/);
  assert.throws(()=>p.apply({...local,token:'SYNTHETIC_CHANGED'}),/preview again/);
  assert.throws(()=>p.apply({...local,language:'en'}),/preview again/);
  assert.equal(p.apply(local).token,'SYNTHETIC_REMOTE');
  assert.equal(local.token,'SYNTHETIC_LOCAL');
});

test('manual statistics restore reexports imported and unrelated local snapshots',()=>{
  const local={...state(),agents:[makeAgent('local'),makeAgent('only-local','EX-003')]};
  const source={...remote(),agents:[{...makeAgent('local'),cycles:22,lastSent:4321},makeAgent('remote-only','EX-004')]};
  const payload=projectCloudConfiguration(source,{statistics:true});
  const result=prepareCloudRestore(payload,local,{statistics:true}).apply(local);
  assert.deepEqual(result.agents,local.agents);
  const projected=projectCloudConfiguration(result,{statistics:true}).optional.statistics;
  assert.equal(projected.find(x=>x.key===local.agents[0].key).cycles,22);
  assert.equal(projected.find(x=>x.key===local.agents[1].key).cycles,5);
  assert.equal(projected.find(x=>x.key===source.agents[1].key).cycles,5);
  const advanced={...result,agents:[{...result.agents[0],cycles:6,lastSent:5555},result.agents[1]]};
  assert.equal(projectCloudConfiguration(advanced,{statistics:true}).optional.statistics.find(x=>x.key===local.agents[0].key).cycles,6);
  assert.equal(result.restoredStatistics.find(x=>x.key===local.agents[0].key).cycles,22);
});

test('restored auto-start candidates use the existing registration eligibility and start only when READY',async()=>{
  const {profile}=await import('../profiles.js');
  const {TEST_PROFILE}=await import('./fixture-profile.js');
  const {registerNewAgents}=await import('../registration.js');
  const {githubClient}=await import('../github.js');
  const {applyResolvedSyncState}=await import('../cloud-local-transaction.js');
  const p=profile({...TEST_PROFILE,autoRegister:true,autoStart:true});
  const tab={id:42,title:'Prevezmi EX-085',url:'https://chatgpt.com/g/'+p.project+'/c/new-85',status:'complete'};
  const item={...makeAgent('new-85','EX-085'),url:tab.url,config:{...makeAgent('new-85','EX-085').config,github:{...p.github,issue:'1'}}};
  const local={...state(),profiles:[],registrationExcluded:[],registrationErrors:{},pendingDiscovery:[]};
  const existing=local.agents[0];
  const payload=projectCloudConfiguration({...local,profiles:[p],agents:[existing,item]},{inventory:true});
  const preview=prepareCloudRestore(payload,local,{inventory:true});
  assert.equal(preview.changes.optional.inventory.deferred.length,1);
  assert.equal(preview.changes.optional.inventory.add.length,0);
  for(const restored of [preview.apply(local),applyResolvedSyncState({state:local,payload,prepareRestore:prepareCloudRestore})]){
    assert.deepEqual(restored.agents,[existing]);
    assert.deepEqual(projectCloudConfiguration(restored,{inventory:true}),payload);
    let status='WAITING',closed=false;
    const fetcher=async(url,opt)=>{
      assert.equal(opt.method,'GET');
      if(url.includes('/contents/'))return {ok:true,json:async()=>({type:'file',encoding:'base64',content:Buffer.from(JSON.stringify({tasks:[{id:'EX-085',role:'A03',issue:1,status,dependencies:[]}]})).toString('base64')})};
      if(url.includes('/issues/'))return {ok:true,json:async()=>({state:closed?'closed':'open'})};
      throw Error('Unexpected request');
    };
    const run=(tabs=[tab])=>registerNewAgents(restored,tabs,githubClient('fixture',fetcher),{readTabs:async()=>tabs,log:()=>{},now:1234});
    assert.equal(await run([]),0);
    assert.equal(await run(),0);
    status='READY';closed=true;
    assert.equal(await run(),0);
    closed=false;
    assert.equal(await run([tab,{...tab,id:43,url:tab.url+'-other'}]),0);
    assert.equal(await run(),1);
    assert.equal(restored.agents[0],existing);
    assert.equal(restored.agents[1].mode,'running');
    assert.equal(restored.agents[1].state,'CHECKING');
    assert.equal(restored.agents[1].cycles,0);
    assert.equal(restored.agents[1].dispatch,null);
    assert.equal(await run(),0);
    assert.equal(restored.agents.length,2);
  }
  const manualProfile={...p,autoStart:false};
  const manualPayload=projectCloudConfiguration({...local,profiles:[manualProfile],agents:[existing,item]},{inventory:true});
  assert.equal(prepareCloudRestore(manualPayload,local,{inventory:true}).apply(local).agents[1].mode,'stopped');
});

test('inventory preview rejects changed relevant exclusions without changing either state',async()=>{
  const {profile}=await import('../profiles.js');
  const {TEST_PROFILE}=await import('./fixture-profile.js');
  const p=profile({...TEST_PROFILE,autoRegister:true,autoStart:true});
  const item=makeAgent('new-85','EX-085');
  item.url='https://chatgpt.com/g/'+p.project+'/c/new-85';
  item.config={...item.config,github:{...p.github,issue:'1'}};
  const local={...state(),profiles:[p],agents:[],registrationExcluded:[]};
  const payload=projectCloudConfiguration({...local,agents:[item]},{inventory:true});
  const preview=prepareCloudRestore(payload,local,{inventory:true});
  assert.equal(preview.changes.optional.inventory.deferred.length,1);
  assert.equal(preview.changes.optional.inventory.add.length,0);
  assert.deepEqual(preview.apply(local).agents,[]);
  const changed={...local,registrationExcluded:[item.key]};
  const unchanged=structuredClone(changed);
  assert.deepEqual(projectCloudConfiguration(changed,{inventory:true}),projectCloudConfiguration(local,{inventory:true}));
  assert.throws(()=>preview.apply(changed),/preview again/);
  assert.deepEqual(changed,unchanged);
  assert.deepEqual(local.registrationExcluded,[]);
  const fresh=prepareCloudRestore(payload,changed,{inventory:true});
  assert.equal(fresh.changes.optional.inventory.add.length,1);
  const restored=fresh.apply(changed);
  assert.equal(restored.agents[0].mode,'stopped');
  assert.deepEqual(restored.registrationExcluded,[item.key]);
  assert.deepEqual(preview.apply({...local,registrationExcluded:['https://chatgpt.com/c/unrelated']}).agents,[]);
});

test('inventory preview rejects changed local ownership hidden by an identical portable projection',()=>{
  const item=makeAgent('hidden','EX-078');
  const incoming=projectCloudConfiguration({...state(),agents:[item]},{inventory:true});
  const local={...state(),agents:[],inventoryPortableSnapshot:incoming.optional.inventory,inventoryLiveBaseline:[]};
  const preview=prepareCloudRestore(incoming,local,{inventory:true});
  assert.equal(preview.changes.optional.inventory.add.length,1);
  const changed={...local,agents:[item]};
  const unchanged=structuredClone(changed);
  assert.deepEqual(projectCloudConfiguration(changed,{inventory:true}),projectCloudConfiguration(local,{inventory:true}));
  assert.throws(()=>preview.apply(changed),/preview again/);
  assert.deepEqual(changed,unchanged);
  assert.deepEqual(local.agents,[]);
  const fresh=prepareCloudRestore(incoming,changed,{inventory:true});
  assert.equal(fresh.changes.optional.inventory.skipped[0].reason,'existing-conversation');
  const runtimeChanged={...changed,agents:[{...item,cycles:7,state:'WAITING'}]};
  assert.deepEqual(fresh.apply(runtimeChanged).agents,runtimeChanged.agents);
});
