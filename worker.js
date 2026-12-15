import {projectOverview} from './project-intelligence.js';
import {archiveAgent,restoreAgent,isArchived,isAvailabilityArchived,reconcileAvailability,canPauseAvailability} from './archive.js';
import {soundAlertSettings,shouldSound} from './sound-alerts.js';
import {updateAttentionBadge} from './attention.js';
import {isSyncSettingMutation} from './cloud-auto-sync.js';
import {createLocalSyncAdapter,applyResolvedSyncState} from './cloud-local-transaction.js';
import {projectCloudConfiguration,projectPortableInventory} from './cloud-configuration.js';
import {prepareCloudRestore} from './cloud-restore.js';
import {createDriveAccount} from './drive-account.js';
import {createCloudBridge,CLOUD_COMMANDS} from './cloud-bridge.js';
import {createCloudUnlockStore} from './cloud-unlock-store.js';
import {createRememberedPasswordStore} from './cloud-remembered-password.js';
import {createCloudAccountSession} from './cloud-account-session.js';
import {createLocalBackup,readLocalBackup,previewLocalBackup,applyLocalBackup} from './local-backup.js';
import {exportConfiguration,previewConfiguration,applyConfiguration} from './portability.js';
import {chatKey,config,newAgent,transition,advance,reserveSignal,settleSignal,upgradeAgent,isGithubStopped,canReopen,reopenAgent,recoverDraftPause,migrateDefaultDelay} from './core.js';
import {githubClient,checkGithub,readProfileDocument} from './github.js';
import {discoveryRequest} from './github-profile-discovery.js';
import {normalizeGithubHealth} from './github-health.js';
import {diagnosticSettings,tabHealth,observeDiagnostic,observeAlertDiagnostic,diagnosticAlerts,draftObservationDue,observeDraftDiagnostic,isDraftPaused,draftObservationLabel,observeResponseDiagnostic,responseDiagnosticLabels} from './diagnostics.js';
import {profile,discover,packageKey,packageFromTitle,projectId,isGeneralProfile} from './profiles.js';
import {probePage} from './probe.js';
import {registerNewAgents,visiblePendingDiscovery} from './registration.js';
const KEY='watchdog', ALARM='watchdog-tick';
let queue=Promise.resolve();
let backupPreview=null;
const serial=fn=>{const p=queue.then(fn);queue=p.catch(()=>{});return p;};
const load=async()=>{const s={automationEnabled:true,agents:[],history:[],language:'sk',theme:'system',token:'',profiles:[],registrationExcluded:[],registrationErrors:{},pendingDiscovery:[],pendingDiscoveryCheckedAt:null,...(await chrome.storage.local.get(KEY))[KEY]};let changed=false;
 // Keep the rate-limit deadline separately so a service-worker restart or a
 // configuration restore cannot erase a deadline observed during a request.
 s.githubHealth=normalizeGithubHealth((await chrome.storage.local.get('githubHealth')).githubHealth??s.githubHealth);
 s.diagnosticSettings=diagnosticSettings(s.diagnosticSettings);
 s.soundSettings=soundAlertSettings(s.soundSettings);
 s.agents=s.agents.map(a=>{const b=upgradeAgent(a);if(b!==a){changed=true;log(s,b,b.reason||'SIGNAL_MODE_MIGRATED');}return b;});
 s.profiles=s.profiles.map(p=>{if(typeof p.defaults?.autoContinue==='boolean')return p;changed=true;return {...p,defaults:{...p.defaults,autoContinue:true}};});
 const migrated=migrateDefaultDelay(s);
 if(changed||migrated!==s)await save(migrated);return migrated;};
const save=async s=>{await chrome.storage.local.set({[KEY]:s});try{await updateAttentionBadge(chrome.action,s.agents);}catch{/* badge failures do not affect stored monitoring state */}};
const client=s=>githubClient(s.token,fetch,{health:s.githubHealth,onHealth:health=>chrome.storage.local.set({githubHealth:{...health}})});
const checkedGithub=async(a,get)=>{const gh=await checkGithub(a,get);return {gh,lastGithubSuccess:gh&&gh.kind!=='unknown'?Date.now():a.lastGithubSuccess??null};};
const log=(s,a,event)=>{s.history.unshift({at:Date.now(),agent:a?.config.name||'',packageId:a?.config.packageId||'',event});};
async function alarm(){if(!await chrome.alarms.get(ALARM))await chrome.alarms.create(ALARM,{periodInMinutes:0.5});}
async function tabs(){return chrome.tabs.query({url:'https://chatgpt.com/*'});}
async function inventory(){return chrome.tabs.query({});}
function applyAvailability(s,ts){
 let changed=false;
 s.agents=s.agents.map(a=>{
   const b=reconcileAvailability(a,ts);
   if(b!==a){changed=true;log(s,b,isArchived(b)?'ARCHIVED':'RESTORED');}
   return b;
 });
 return changed;
}
// Tab events update local inventory only; they never run monitoring or dispatch.
async function reconcileTabs(){
 const s=await load();let ts;
 try{ts=await inventory();}catch{return;}
 if(applyAvailability(s,ts))await save(s);
}
function match(a,ts){return ts.find(t=>t.id===a.tabId&&chatKey(t.url)===a.key)||ts.find(t=>chatKey(t.url)===a.key);}
async function inspect(t,a,observationOnly=false){if(!t||t.discarded||t.status==='loading')return {kind:'missing'};try{const [r]=await chrome.scripting.executeScript({target:{tabId:t.id},func:probePage,args:[observationOnly?{action:'observeDraft',key:a.key}:{signal:!!a.config.autoContinue,observeResponse:true,key:a.key}]});return r?.result||{kind:'unknown'};}catch{return {kind:'unknown',reason:'PROBE_FAILED'};}}
function notify(a,sound=false){const msg=[a.config.packageId,a.state,a.reason].filter(Boolean).join(" · ");chrome.notifications.create('aw-'+a.id,{type:'basic',iconUrl:'icon.png',title:a.config.name,message:msg,silent:!sound}).catch(()=>{});}
async function dispatch(a){
  try{const t=await chrome.tabs.get(a.tabId);if(t.discarded||t.status==='loading'||chatKey(t.url)!==a.key)return {reason:'TAB_CHANGED'};
    const [r]=await chrome.scripting.executeScript({target:{tabId:t.id},func:probePage,args:[{action:'send',key:a.key,signalId:a.dispatch.signalId,prompt:a.config.prompt}]});
    return r?.result||{reason:'SEND_UNCERTAIN'};
  }catch{return {reason:'SEND_UNCERTAIN'};}
}
async function tick(s,force=false){
 const before=new Map(s.agents.map(a=>[a.id,a])),notifications=[];
 const ts=await inventory(),get=client(s);
 if(!Array.isArray(ts))throw Error('Tab inventory unavailable');
 applyAvailability(s,ts);
 // Existing 30-second alarm also discovers new conversations. No extra permissions.
 if(s.automationEnabled!==false){try{await registerNewAgents(s,ts,get,{readTabs:tabs,log});}catch{log(s,null,'AUTO_DISCOVERY_ERROR: SCAN_FAILED');}}
 // Poll only agents stopped by GitHub; never poll manual stops or pauses for reopening.
 const due=a=>force||Date.now()-a.lastCheck>=a.config.interval*1000;
 const checked=new Set();
 s.agents=await Promise.all(s.agents.map(async a=>{
   if(s.automationEnabled===false||!isGithubStopped(a)||!due(a))return a;
   const {gh,lastGithubSuccess}=await checkedGithub(a,get);checked.add(a.id);
   return {...a,lastCheck:Date.now(),githubState:gh,lastGithubSuccess};
 }));
 const conflict=(a,b)=>a.id!==b.id&&(a.key===b.key||(packageKey(a.config)&&packageKey(a.config)===packageKey(b.config)));
 const reopenable=s.agents.filter(a=>checked.has(a.id)&&canReopen(a,a.githubState));
 const competing=s.agents.filter(a=>a.mode==='running'||isGithubStopped(a));
 s.agents=s.agents.map(a=>{
   if(!reopenable.includes(a)||competing.some(b=>conflict(a,b)))return a;
   const b=reopenAgent(a,a.githubState);log(s,b,'AUTO_REOPENED');return b;
 });
 const running=s.agents.filter(a=>a.mode==='running');
 const draftCompetitors=s.agents.filter(a=>a.mode==='running'||isDraftPaused(a)||isGithubStopped(a));
 const duplicate=a=>running.some(b=>conflict(a,b));
 const updates=await Promise.all(s.agents.map(async a=>{
   if(isArchived(a))return a;
   if(draftObservationDue(a,force)){
     const t=match(a,ts),probe=await inspect(t,a,true);
     const diagnostics=observeDraftDiagnostic(a.diagnostics,t,probe);
     // A warning observed during a temporary pause is a distinct unresolved pause.
     // An idle, verified empty composer can only restore monitoring; it cannot send.
     // The next ordinary tick rechecks identity, GitHub, signal, delay and limits.
     const mayRecover=s.automationEnabled!==false&&!draftCompetitors.some(b=>conflict(a,b));
     const next=(probe.kind==='blocked'&&probe.reason==='UI_ALERT')||mayRecover?recoverDraftPause(a,probe):a;
     return {...next,diagnostics};
   }
   if(a.mode!=='running'||(!force&&Date.now()-a.lastCheck<a.config.interval*1000))return a;
   if(a.config.autoContinue&&duplicate(a))return {...a,mode:'paused',state:'PAUSED',reason:'DUPLICATE_PACKAGE',lastActivity:Date.now()};
   const t=match(a,ts),b={...a,tabId:t?.id??null,url:t?.url??a.url};
   const [probe,{gh,lastGithubSuccess}]=await Promise.all([inspect(t,b),checkedGithub(b,get)]);checked.add(a.id);
   const next=advance(b,probe,gh);
   return {...next,lastGithubSuccess,diagnostics:isDraftPaused(next)?observeDraftDiagnostic(b.diagnostics,t,probe):{...observeDiagnostic(b.diagnostics,t,probe),responseObservation:observeResponseDiagnostic(t,probe)}};
 }));
 for(let i=0;i<updates.length;i++){
   const a=s.agents[i],b=updates[i];let visual=false;
   if(a.state!==b.state||a.reason!==b.reason||a.cycles!==b.cycles){
     log(s,b,`${b.state}: ${b.reason}`);
     visual=['PAUSED','STOPPED'].includes(b.state)||(b.state==='READY'&&!b.config.autoContinue)||(b.state==='WAITING'&&b.reason.startsWith('SIGNAL_'));
   }
   const sound=shouldSound(before.get(b.id)||a,b,s.soundSettings);
   if(visual||sound)notifications.push({agent:b,sound});
 }
 s.agents=updates;
 const reserved=[];
 for(let i=0;i<s.agents.length;i++){
   const a=s.agents[i];if(!isArchived(a)&&s.automationEnabled!==false&&a.mode==='running'&&a.state==='READY'&&a.config.autoContinue&&(!a.config.github.enabled||checked.has(a.id))){
     const b=reserveSignal(a);s.agents[i]=b;reserved.push({i,b});log(s,b,'SIGNAL_RESERVED');
   }
 }
 // Store all reservations before dispatch; restart recovery never replays them.
 await save(s);
 for(const n of notifications)notify(n.agent,n.sound);
 if(!reserved.length)return;
 const results=await Promise.all(reserved.map(async ({i,b})=>({i,b,result:await dispatch(b)})));
 for(const {i,b,result} of results){const after=settleSignal(b,result);const alertObservation=observeAlertDiagnostic(result);if(alertObservation)after.diagnostics={...after.diagnostics,alertObservation};s.agents[i]=after;log(s,after,result.kind==='sent'?'SIGNAL_SENT':`${after.state}: ${after.reason}`);if(after.mode!=='running')notify(after,shouldSound(b,after,s.soundSettings));}
 await save(s);
}
async function saveImportedConfiguration(s,next){
 const changed=new Set([...next.profiles.filter(p=>JSON.stringify(s.profiles.find(q=>q.id===p.id))!==JSON.stringify(p)).map(p=>p.id),...s.profiles.filter(p=>!next.profiles.some(q=>q.id===p.id)).map(p=>p.id)]);
 next.pendingDiscovery=s.pendingDiscovery.filter(r=>!changed.has(r.profileId));
 next.registrationErrors={...s.registrationErrors};for(const id of changed)delete next.registrationErrors[id];
 await save(next);return true;
}
const driveAccount=createDriveAccount({identity:chrome.identity,manifest:chrome.runtime.getManifest?.(),permissions:chrome.permissions});
// Only explicit settings mutations trigger cloud synchronization; monitoring ticks
// and sync-origin storage commits never recursively schedule another sync.
const cloudBridge=createCloudBridge({
 account:driveAccount,unlockStore:createCloudUnlockStore(chrome.storage.session),
 rememberedStore:createRememberedPasswordStore(chrome.storage.local),
 accountSession:createCloudAccountSession(chrome.storage.session,chrome.storage.local),
 createSyncAdapter:(accountId,selection)=>createLocalSyncAdapter({
   accountId,
   project:state=>projectCloudConfiguration(state,selection),
   applyPayload:(state,payload)=>applyResolvedSyncState({state,payload,prepareRestore:prepareCloudRestore}),
   transaction:fn=>serial(async()=>{
     const state=await load();
     return fn(state,next=>saveImportedConfiguration(state,next));
   })
 }),
 readState:()=>serial(load),
 commitState:(expected,next)=>serial(async()=>{
   const current=await load();
   if(JSON.stringify(current)!==JSON.stringify(expected))throw Error('Configuration changed; preview again');
   await saveImportedConfiguration(current,next);
 })
});
// Bind fallback metadata to the saved schema used by the explicit scan.
const bulkScanMapping=p=>JSON.stringify([p.project,p.pattern,p.roleField,p.issueField]);
// General profiles only use an explicit local scan and selection.
const generalScanMapping=p=>JSON.stringify([p.kind,p.id,p.defaults]);
async function bulkAddGeneral(s,p,m){
 const requested=new Map((m.selections||[]).filter(r=>Number.isInteger(r.tabId)).map(r=>[r.tabId,r]));
 const out=[];let count=0;
 for(const tabId of new Set(m.tabIds||[])){
  const expected=requested.get(tabId);
  const t=await chrome.tabs.get(tabId).catch(()=>null);
  const item={tabId,packageId:'',title:t?.title||'',outcome:'skipped',reason:'BULK_STALE_TAB'};
  if(!expected||expected.scanMapping!==generalScanMapping(p)||!t||!chatKey(t.url)||chatKey(t.url)!==expected.key||t.discarded||t.status==='loading'){out.push(item);continue;}
  if(s.agents.some(a=>a.key===expected.key)){item.reason='CONVERSATION_DUPLICATE';out.push(item);continue;}
  const [r]=discover([t],s.agents,p);
  if(!r||r.reason){item.reason=r?.reason||'BULK_STALE_TAB';out.push(item);continue;}
  const b=newAgent(t.url,t.id,r.config);
  s.agents.push(b);s.registrationExcluded=s.registrationExcluded.filter(k=>k!==b.key);
  log(s,b,'GENERAL_PROFILE_ADDED');count++;
  out.push({...item,outcome:'stopped',reason:'BULK_MANUAL_START'});
 }
 await save(s);
 return {count,started:0,stopped:count,skipped:out.length-count,results:out};
}
// Explicit bulk addition initializes monitoring only; dispatch remains in tick.
async function bulkAddSelected(s,p,m,results,get){
 const requested=new Map((m.selections||[]).filter(r=>Number.isInteger(r.tabId)).map(r=>[r.tabId,r]));
 const selected=new Set(m.tabIds||[]);
 const out=[];let count=0,started=0;
 const wantsStart=p.autoRegister===true&&p.autoStart===true;
 const currentIdentity=(t,r)=>t&&chatKey(t.url)===r.key&&(!p.project||projectId(t.url)===p.project)&&packageFromTitle(t.title,p)===r.packageId&&!t.discarded&&t.status!=='loading';
 for(const tabId of selected){
  const expected=requested.get(tabId);
  let r=results?.find(x=>x.tabId===tabId);
  const item={tabId,packageId:expected?.packageId||r?.packageId||'',outcome:'skipped',reason:''};
  const skip=reason=>{item.reason=reason;out.push(item);};
  // If the queue is temporarily unreadable, use the configuration from the
  // explicit successful scan, never invent a role/issue or reuse readiness.
  // Reconstruct against the current saved profile so changed settings cannot
  // be silently replaced by the scan's old configuration.
  if(results===null&&expected?.config&&expected.scanMapping===bulkScanMapping(p)){
   try{
    const previous=expected.config;
    const cfg=config({...p.defaults,name:previous.name,packageId:expected.packageId,github:{...p.github,issue:previous.github.issue}});
    if(JSON.stringify(cfg)===JSON.stringify(previous))r={...expected,config:cfg,reason:''};
   }catch{/* no usable verified scan configuration */}
  }
  if(results===null&&!r){skip('PROFILE_READ_FAILED');continue;}
  if(!r||!expected||expected.key!==r.key||expected.packageId!==r.packageId){skip('BULK_STALE_TAB');continue;}
  if(r.reason&&r.reason!=='UNKNOWN_STATUS'){skip(r.reason);continue;}
  const t=await chrome.tabs.get(tabId).catch(()=>null);
  if(!currentIdentity(t,r)){skip('BULK_STALE_TAB');continue;}
  const gh=await checkGithub({config:r.config},get);
  const latest=await tabs();
  const live=latest.find(x=>x.id===tabId);
  if(!currentIdentity(live,r)){skip('BULK_STALE_TAB');continue;}
  if(s.agents.some(x=>x.key===r.key)){skip('CONVERSATION_DUPLICATE');continue;}
  if(s.agents.some(x=>packageKey(x.config)===packageKey(r.config))){skip('PACKAGE_DUPLICATE');continue;}
  const duplicate=latest.some(x=>chatKey(x.url)&&x.id!==tabId&&(
   (chatKey(x.url)!==r.key&&(!p.project||projectId(x.url)===p.project)&&packageFromTitle(x.title,p)===r.packageId)||
   (chatKey(x.url)===r.key&&packageFromTitle(x.title,p)!==r.packageId)));
  if(duplicate){skip('PACKAGE_DUPLICATE');continue;}
  const finalTab=await chrome.tabs.get(tabId).catch(()=>null);
  if(!currentIdentity(finalTab,r)){skip('BULK_STALE_TAB');continue;}
  let b=newAgent(finalTab.url,finalTab.id,r.config);
  b.githubState=gh;b.lastGithubSuccess=gh&&gh.kind!=='unknown'?Date.now():null;
  if(!wantsStart)item.reason='BULK_AUTOSTART_OFF';
  else if(s.automationEnabled===false)item.reason='BULK_GLOBAL_OFF';
  else if(gh?.kind==='stop')item.reason=gh.reason;
  else{
   b=transition(b,'start');item.outcome='started';started++;
   // Monitoring starts even while readiness is unknown or dependencies wait.
   // The ordinary tick must still obtain its own readiness and signal checks.
   if(gh?.kind!=='ready'){b.state='WAITING';b.reason=gh?.reason||'GITHUB_CHECK_FAILED';}
   item.reason=b.reason||'BULK_STARTED';
  }
  if(item.outcome!=='started'){item.outcome='stopped';b.reason=item.reason;}
  s.agents.push(b);s.registrationExcluded=s.registrationExcluded.filter(k=>k!==b.key);
  log(s,b,item.outcome==='started'?'AUTO_CONFIGURED_STARTED':'AUTO_CONFIGURED');count++;out.push(item);
 }
 await save(s);return {count,started,stopped:count-started,skipped:out.length-count,results:out};
}
async function handle(m){const s=await load();const a=s.agents.find(x=>x.id===m.id);const requireAgent=()=>{if(!a)throw Error('Agent not found');};const requireActiveAgent=()=>{requireAgent();if(isArchived(a))throw Error('Restore archived conversation first');};switch(m.type){case 'list':{const ts=await tabs();return {...s,agents:s.agents.map(a=>{const health=tabHealth(match(a,ts));return {...a,tabHealth:health,draftObservationLabel:draftObservationLabel(a,health),responseDiagnosticLabels:responseDiagnosticLabels(a,health),diagnosticAlerts:diagnosticAlerts(a,s.diagnosticSettings,health)};}),token:undefined,cloudSyncBases:undefined,inventoryPortableSnapshot:undefined,inventoryLiveBaseline:undefined,portableInventory:Array.isArray(s.inventoryPortableSnapshot)?projectPortableInventory(s):[],hasToken:!!s.token,pendingDiscovery:s.automationEnabled===false?[]:visiblePendingDiscovery(s,ts),tabs:ts.filter(t=>chatKey(t.url)).map(t=>({id:t.id,title:t.title,url:t.url}))};}case 'projectOverview':{const p=s.profiles.find(x=>x.id===m.profileId&&x.github.enabled&&x.github.path);if(!p)throw Error('Profile not found');const doc=await readProfileDocument(p,client(s));return {...projectOverview(doc,p,s.agents),at:Date.now()};}case 'configurationExport':return exportConfiguration(s);case 'configurationPreview':return previewConfiguration(m.configuration,s);case 'configurationImport':return saveImportedConfiguration(s,applyConfiguration(m.configuration,s,m.revision));case 'encryptedBackupExport':return createLocalBackup(s,m.password,m.includeToken===true);case 'encryptedBackupPreview':{backupPreview=null;const payload=await readLocalBackup(m.envelope,m.password);const p=previewLocalBackup(payload,s);const id=crypto.randomUUID();backupPreview={id,payload,revision:p.revision,previousToken:s.token};return {id,changes:p.changes};}case 'encryptedBackupCancel':{if(backupPreview?.id===m.previewId)backupPreview=null;return true;}case 'encryptedBackupImport':{const p=backupPreview;if(!p||p.id!==m.previewId)throw Error('Backup preview expired; open the file again');backupPreview=null;if(s.token!==p.previousToken)throw Error('Configuration changed; preview again');return saveImportedConfiguration(s,applyLocalBackup(p.payload,s,p.revision,m.restoreToken===true));}case 'profileSave':{const p=profile(m.profile);s.profiles=s.profiles.filter(x=>x.id!==p.id);s.profiles.push(p);s.pendingDiscovery=s.pendingDiscovery.filter(r=>r.profileId!==p.id);break;}case 'profileRemove':s.profiles=s.profiles.filter(x=>x.id!==m.profileId);delete s.registrationErrors[m.profileId];s.pendingDiscovery=s.pendingDiscovery.filter(r=>r.profileId!==m.profileId);break;case 'profileDiscovery':{if(!await chrome.permissions.contains({origins:['https://api.github.com/*']}))throw Error('GitHub permission denied');return discoveryRequest(m,client(s),{hasToken:!!s.token});}case 'discover':case 'bulkAdd':{const p=s.profiles.find(x=>x.id===m.profileId);if(!p)throw Error('Profile not found');if(isGeneralProfile(p)){if(m.type==='discover')return discover(await tabs(),s.agents,p).map(r=>({...r,scanMapping:generalScanMapping(p)}));return bulkAddGeneral(s,p,m);}const get=client(s);let doc;try{doc=await readProfileDocument(p,get);}catch(e){if(m.type==='discover')throw e;return bulkAddSelected(s,p,m,null,get);}const results=discover(await tabs(),s.agents,p,doc);if(m.type==='discover')return results.map(r=>({...r,scanMapping:bulkScanMapping(p)}));return bulkAddSelected(s,p,m,results,get);}case 'add':{const t=await chrome.tabs.get(m.tabId);const key=chatKey(t.url);if(!key||s.agents.some(x=>x.key===key))throw Error('Invalid or already tracked conversation');const b=newAgent(t.url,t.id,m.config);s.agents.push(b);s.registrationExcluded=s.registrationExcluded.filter(k=>k!==b.key);log(s,b,'ADDED');break;}case 'archive':requireAgent();Object.assign(a,archiveAgent(a));log(s,a,'ARCHIVED');break;case 'restore':requireAgent();s.agents=s.agents.map(x=>x.id===a.id?restoreAgent(x):x);log(s,a,'RESTORED');break;case 'edit':requireActiveAgent();a.config=config(m.config);a.lastGithubSuccess=null;a.githubState=null;a.readySignal=null;a.readySince=null;a.lastCheck=0;a.pending=false;if(a.mode==='running')a.state='CHECKING';log(s,a,'CONFIG_UPDATED');break;case 'remove':requireAgent();s.registrationExcluded=[...new Set([...s.registrationExcluded,a.key])];s.agents=s.agents.filter(x=>x.id!==a.id);log(s,a,'REMOVED');break;case 'action':if(!isAvailabilityArchived(a)||!['stop','pause'].includes(m.action))requireActiveAgent();Object.assign(a,transition(a,m.action));if(['start','resume','pause','stop'].includes(m.action))a.diagnostics={...a.diagnostics,busySince:null,idleSince:null};log(s,a,m.action);break;case 'all':if(!['start','pause','resume','stop'].includes(m.action))throw Error('Invalid action');s.agents=s.agents.map(x=>(!isArchived(x)||(isAvailabilityArchived(x)&&['stop','pause'].includes(m.action)))&&((m.action==='resume'&&x.mode==='paused')||(m.action==='start'&&x.mode==='stopped')||(m.action==='pause'&&(x.mode==='running'||isDraftPaused(x)||canPauseAvailability(x)))||(m.action==='stop'&&(x.mode!=='stopped'||isGithubStopped(x)||(isAvailabilityArchived(x)&&['GH_STOP','ISSUE_CLOSED'].includes(x.reason)))))?{...transition(x,m.action),diagnostics:{...x.diagnostics,busySince:null,idleSince:null}}:x);log(s,null,'ALL '+m.action);break;case 'settings':if(typeof m.automationEnabled==='boolean'){s.automationEnabled=m.automationEnabled;if(!m.automationEnabled){s.pendingDiscovery=[];s.pendingDiscoveryCheckedAt=null;}log(s,null,m.automationEnabled?'AUTOMATION_ENABLED':'AUTOMATION_DISABLED');}if(m.soundSettings&&typeof m.soundSettings==='object')s.soundSettings=soundAlertSettings({...s.soundSettings,...m.soundSettings});if(m.diagnosticSettings&&typeof m.diagnosticSettings==='object')s.diagnosticSettings=diagnosticSettings({...s.diagnosticSettings,...m.diagnosticSettings});if(['sk','en'].includes(m.language))s.language=m.language;if(['system','light','dark'].includes(m.theme))s.theme=m.theme;if(typeof m.token==='string')s.token=m.token.trim();break;case 'open':requireAgent();{const t=match(a,await tabs());if(t){await chrome.tabs.update(t.id,{active:true});await chrome.windows.update(t.windowId,{focused:true});}else await chrome.tabs.create({url:a.url});return true;}case 'prepare':requireActiveAgent();{await tick(s,true);const b=s.agents.find(x=>x.id===m.id);if(isArchived(b))throw Error('Restore archived conversation first');Object.assign(b,transition(b,'prepare'));log(s,b,'USER_REVIEW');await save(s);return {prompt:b.config.prompt};}case 'check':await tick(s,true);return true;case 'clearHistory':s.history=[];break;default:throw Error('Unknown command');}await save(s);return true;}
chrome.runtime.onMessage.addListener((m,sender,respond)=>{if(sender.id!==chrome.runtime.id||!sender.url?.startsWith(chrome.runtime.getURL('')))return false;const cloud=CLOUD_COMMANDS.has(m?.type);if(cloud&&sender.url!==chrome.runtime.getURL('dashboard.html'))return false;(cloud?cloudBridge.dispatch(m):serial(()=>handle(m))).then(data=>{if(isSyncSettingMutation(m.type))cloudBridge.settingsChanged();respond({ok:true,data});},e=>respond({ok:false,error:String(e.message)}));return true;});
const availabilityChanged=()=>serial(reconcileTabs).catch(console.error);
chrome.tabs.onRemoved?.addListener(availabilityChanged);
chrome.tabs.onCreated?.addListener(availabilityChanged);
chrome.tabs.onReplaced?.addListener(availabilityChanged);
chrome.tabs.onUpdated?.addListener((_id,change)=>{
 if('url' in change||'pendingUrl' in change||'status' in change||'discarded' in change)availabilityChanged();
});
chrome.alarms.onAlarm.addListener(a=>{if(a.name===ALARM)serial(async()=>tick(await load())).catch(console.error);});
chrome.runtime.onInstalled.addListener(()=>{chrome.storage.local.setAccessLevel({accessLevel:'TRUSTED_CONTEXTS'}).catch(()=>{});alarm().catch(console.error);});
chrome.runtime.onStartup.addListener(()=>{alarm().catch(console.error);serial(async()=>tick(await load(),true)).catch(console.error);});
chrome.action.onClicked.addListener(()=>chrome.tabs.create({url:chrome.runtime.getURL('dashboard.html')}));
chrome.notifications.onClicked.addListener(()=>chrome.tabs.create({url:chrome.runtime.getURL('dashboard.html')}));
alarm().catch(console.error);
serial(async()=>{const s=await load();await updateAttentionBadge(chrome.action,s.agents);}).catch(()=>{});
