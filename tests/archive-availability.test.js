import test from 'node:test';
import assert from 'node:assert/strict';
import {archiveAgent,restoreAgent,isArchived,isAvailabilityArchived,reconcileAvailability} from '../archive.js';
import {newAgent,transition,upgradeAgent,isGithubStopped} from '../core.js';
import {registrationCandidates} from '../registration.js';
import {exportConfiguration,applyConfiguration,previewConfiguration} from '../portability.js';
import {projectCloudConfiguration} from '../cloud-configuration.js';
import {prepareCloudRestore} from '../cloud-restore.js';

const make=()=>({...transition(newAgent('https://chatgpt.com/c/fictional',10,{name:'Fixture',autoContinue:false},1),'start',2),
 cycles:7,lastSent:3,readySince:4,readySignal:'marker',state:'READY',consumedSignals:['prior']});
const tab=(id=20,other={})=>({id,url:'https://chatgpt.com/g/g-example/c/fictional',status:'complete',...other});
test('availability close and reopen preserve identity, history-related fields and counters through JSON storage',()=>{
 const a=make(),arch=reconcileAvailability(a,[],5);
 assert.equal(arch.archivedAt,5);assert.equal(arch.archiveOrigin,'availability');assert.deepEqual({...arch,archivedAt:undefined,archiveOrigin:undefined},{...a,archivedAt:undefined,archiveOrigin:undefined});
 const stored=upgradeAgent(JSON.parse(JSON.stringify(arch)),6);
 const restored=reconcileAvailability(stored,[tab()],7);
 assert.equal(isArchived(restored),false);assert.equal(restored.tabId,20);assert.equal(restored.id,a.id);assert.equal(restored.key,a.key);
 assert.equal(restored.cycles,a.cycles);assert.equal(restored.lastSent,a.lastSent);assert.deepEqual(restored.config,a.config);
 assert.deepEqual(restored.consumedSignals,a.consumedSignals);assert.equal(restored.mode,'running');assert.equal(restored.state,'CHECKING');assert.equal(restored.readySince,null);assert.equal(restored.readySignal,null);
 assert.equal(reconcileAvailability(restored,[tab()],8),restored);
});
test('matching duplicates, discarded and loading tabs and pending navigation do not prove absence',()=>{
 const a=make();
 for(const ts of [[tab(10,{discarded:true})],[tab(10,{status:'loading'})],[tab(10,{discarded:true}),tab(20)],[tab(20,{status:'loading'})],
 [{id:10,status:'loading',url:'about:blank'}],[{id:10,status:'complete'}],[{id:99,pendingUrl:a.url,url:'about:blank',status:'loading'}],
 [{id:99,status:'loading'}],null,undefined]){
   assert.equal(reconcileAvailability(a,ts,3),a);
 }
 assert.equal(isAvailabilityArchived(reconcileAvailability(a,[{id:10,url:'https://example.test/',status:'complete'}],3)),true);
});
test('manual and legacy archives remain archived even with a matching tab',()=>{
 const a=transition(make(),'stop',3);
 for(const arch of [archiveAgent(a,4),{...a,archivedAt:4,reason:'ARCHIVED'}]){
  assert.equal(isAvailabilityArchived(arch),false);
  assert.equal(reconcileAvailability(arch,[tab()],5),arch);
  assert.equal(restoreAgent(arch).mode,'stopped');assert.equal(restoreAgent(arch).reason,'USER');
 }
});
test('manual stop, pause, completed and uncertain lifecycle stay intact on return',()=>{
 for(const a of [transition(make(),'stop'),transition(make(),'pause'),{...make(),mode:'stopped',state:'STOPPED',reason:'MAX_CYCLES'},
 {...make(),mode:'paused',state:'PAUSED',reason:'SEND_UNCERTAIN',consumedSignals:['prior','reserved']},
 {...make(),mode:'running',state:'REVIEW',reason:'USER_REVIEW',pending:true}]){
  const arch=reconcileAvailability(a,[],10),b=reconcileAvailability(arch,[tab()],11);
  for(const key of ['mode','state','reason','pending','dispatch','cycles','consumedSignals'])assert.deepEqual(b[key],a[key],key);
 }
});
test('persisted reservation recovery remains uncertain and consumed; archive is not GitHub reopening',()=>{
 const a={...make(),dispatch:{signalId:'reserved',at:10},consumedSignals:['reserved'],state:'SENDING',reason:'SIGNAL_RESERVED'};
 const arch=reconcileAvailability(a,[],11),migrated=upgradeAgent(JSON.parse(JSON.stringify(arch)),12);
 const b=reconcileAvailability(migrated,[tab()],13);
 assert.equal(b.mode,'paused');assert.equal(b.reason,'SEND_UNCERTAIN_RESTART');assert.deepEqual(b.consumedSignals,['reserved']);assert.equal(b.cycles,7);
 const gh={...make(),mode:'stopped',state:'STOPPED',reason:'GH_STOP',config:{...make().config,github:{enabled:true}}};
 assert.ok(isGithubStopped(gh));assert.equal(isGithubStopped(reconcileAvailability(gh,[],14)),false);
});
test('portable formats remain compatible and never overwrite local archived lifecycle',()=>{
 const a=reconcileAvailability(make(),[],3),state={agents:[a],profiles:[],history:[{at:4,agent:'Fixture',packageId:'',event:'ARCHIVED'}],language:'en',theme:'system'};
 const cfg=exportConfiguration(state);
 assert.deepEqual(applyConfiguration(cfg,state,previewConfiguration(cfg,state).revision).agents,[a]);
 const cloud=projectCloudConfiguration(state,{inventory:true,history:true,statistics:true});
 assert.deepEqual(Object.keys(cloud.optional.inventory[0]),['key','url','config']);
 assert.deepEqual(cloud.optional.statistics,[{key:a.key,cycles:a.cycles,lastSent:a.lastSent}]);
 assert.deepEqual(prepareCloudRestore(cloud,state,{inventory:true,history:true,statistics:true}).apply(state).agents,[a]);
 assert.deepEqual(registrationCandidates([tab()],[a],[]),[]);
});
