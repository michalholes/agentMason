import {manualDriveBackups,driveSyncJournal} from './drive-backups.js';
import {manualDriveWorkflow} from './drive-workflow.js';

import {createCloudSyncRunner} from './cloud-sync-runner.js';
import {OPTIONAL_CATEGORIES} from './cloud-configuration.js';
import {createAutomaticSync} from './cloud-auto-sync.js';

export const CLOUD_COMMANDS=new Set(['cloudStatus','cloudBegin','cloudConfirm','cloudDisconnect','cloudList','cloudExport','cloudPreview','cloudApply','cloudCancel','cloudSyncRun','cloudSyncCancel','cloudSyncEnable','cloudSyncDisable','cloudForgetPassword']);

// Cloud network requests are separate from the monitoring queue. The caller
// serializes local state reads and compare-and-commit with its existing worker.
export function createCloudBridge({account,readState,commitState,createSyncAdapter,unlockStore=null,rememberedStore=null,accountSession=null}){
  let queue=Promise.resolve(),workflow=null,syncSession=null,initialized=!unlockStore&&!accountSession,generation=0,previewGeneration=0;
  function invalidatePreview(){previewGeneration++;workflow?.cancel();}
  function connectWorkflow(){workflow=manualDriveWorkflow({drive:manualDriveBackups(account.authorizedFetch),readState,commitState});}
  let cleanupRequired=false,cleanupPersistenceUnavailable=false;
  async function reset(reason='disabled'){
    invalidatePreview();workflow=null;syncSession?.runner.cancelReview();syncSession=null;
    const outcomes=await Promise.allSettled([
      automatic.stop(reason),Promise.resolve().then(()=>accountSession?.clear())
    ]);
    if(outcomes.some(x=>x.status==='rejected'))throw Error('Drive session cleanup failed');
  }
  async function finishCleanup(){
    await accountSession?.clearCleanup();
    cleanupRequired=false;cleanupPersistenceUnavailable=false;
  }
  async function disconnect({forget=false}={}){
    // Persist the user's disconnect intent before attempting removals. A failed
    // deletion must not allow the old account OR automatic unlock to resume.
    cleanupRequired=true;cleanupPersistenceUnavailable=false;
    try{await accountSession?.markCleanup();}
    catch{cleanupPersistenceUnavailable=true;}
    // Attempt every cleanup independently even if the marker or a store fails.
    const [session,grant,credential]=await Promise.allSettled([
      reset(),Promise.resolve().then(()=>account.disconnect?.()),
      forget?Promise.resolve().then(()=>rememberedStore?.clear()):Promise.resolve()
    ]);
    if(session.status==='fulfilled'&&grant.status==='fulfilled'){
      try{await finishCleanup();}catch{/* Retry marker cleanup explicitly. */}
    }
    if(cleanupRequired)throw Error(cleanupPersistenceUnavailable?
      'Drive disconnect cleanup could not be persisted':'Drive disconnect cleanup failed');
    if(credential.status==='rejected')throw Error('Local password removal failed');
    return true;
  }
  function active(){
    if(!account.status().account||!workflow)throw Error('Connect and confirm a Drive account first');
    return workflow;
  }
  function enqueue(fn){const p=queue.then(fn);queue=p.catch(()=>{});return p;}
  async function runSync(m){
        active();
        if(typeof createSyncAdapter!=='function')throw Error('Synchronization storage is unavailable');
        const accountId=account.status().account.id;
        if(m.accountId!==undefined&&m.accountId!==accountId)throw Error('Confirmed account changed');
        const selection=Object.fromEntries(OPTIONAL_CATEGORIES.map(k=>[k,m.selection?.[k]===true]));
        const selectionKey=JSON.stringify(selection);
        if(!syncSession||syncSession.accountId!==accountId||syncSession.selectionKey!==selectionKey){
          syncSession?.runner.cancelReview();
          const adapter=createSyncAdapter(accountId,selection);
          syncSession={accountId,selectionKey,runner:createCloudSyncRunner({accountId,...driveSyncJournal(account.authorizedFetch),...adapter})};
        }
        return syncSession.runner.run({enabled:true,password:m.password,initialChoice:m.initialChoice,choices:m.choices,forkChoices:m.forkChoices,ticket:m.ticket});
  }
  const automatic=createAutomaticSync({run:runSync,enqueue,unlockStore});
  async function initialize(){
    if(initialized)return;
    const current=generation;
    try{
      // A pending marker has priority over all saved authorization/unlock
      // data. If we cannot read the marker, do not attempt automatic resume.
      try{
        if(await accountSession?.pendingCleanup()){cleanupRequired=true;return;}
      }catch{cleanupRequired=true;cleanupPersistenceUnavailable=true;return;}
      const saved=await unlockStore?.read();
      const confirmedId=await accountSession?.read()||saved?.accountId;
      if(confirmedId&&current===generation){
        await account.resume(confirmedId);
        if(current===generation){
          connectWorkflow();
          if(saved?.accountId===confirmedId)automatic.restore(saved);
          else if(saved)await automatic.stop();
        }
      }
    }catch(error){
      if(current===generation){
        try{await disconnect();}catch{/* status exposes incomplete cleanup */}
      }
    }finally{initialized=true;}
  }
  async function status(){
    const current=account.status();
    if(!current.account&&workflow){
      try{await disconnect();}catch{/* Retry cleanup remains visible. */}
    }else if(!current.account&&automatic.status().enabled)await automatic.stop('disconnected');
    let remembered=false,localPasswordSaved=false,credentialUnavailable=false;
    try{
      const presence=await rememberedStore?.presence(current.account?.id);
      remembered=presence?.matching===true;
      localPasswordSaved=presence?.saved===true;
    }catch{credentialUnavailable=true;}
    return {...current,account:workflow?current.account:null,remembered,localPasswordSaved,credentialUnavailable,cleanupRequired,cleanupPersistenceUnavailable,automatic:automatic.status()};
  }
  // Only successful explicit operations may replace a remembered password.
  // Empty fields request the stored credential; never return it to the UI.
  async function withPassword(m,operation,accepted=()=>true){
    active();
    const accountId=account.status().account.id;
    if(m.accountId!==undefined&&m.accountId!==accountId)throw Error('Confirmed account changed');
    const password=m.password||await rememberedStore?.read(accountId);
    if(typeof password!=='string'||Array.from(password).length<8)throw Error('Password must contain at least 8 characters');
    const result=await operation(password);
    if(m.previewGeneration!==undefined&&m.previewGeneration!==previewGeneration)throw Error('Backup preview cancelled');
    if(m.remember===true&&accepted(result)&&account.status().account?.id===accountId){
      try{
        if(!rememberedStore)throw Error('Local password storage unavailable');
        await rememberedStore.save(accountId,password);
      }catch{
        // The backup/preview/sync already succeeded. Do not misreport it as
        // failed or encourage a duplicate remote write.
        return {...result,credentialWarning:true};
      }
    }
    return result;
  }
  async function handle(m){
    switch(m.type){
      case 'cloudBegin':{
        // A new connection is explicit; finish any old session cleanup before
        // asking for authorization. Do not retain a stale unlock on failure.
        await disconnect();
        return account.begin();
      }
      case 'cloudConfirm':{
        const confirmed=account.confirm(m.accountId);
        try{
          await rememberedStore?.confirmAccount(confirmed.id);
          await accountSession?.save(confirmed.id);
          connectWorkflow();cleanupRequired=false;
          return confirmed;
        }catch{
          // Confirmation is not complete until local session persistence
          // succeeds. Roll back the active grant and any partial session.
          try{await disconnect();}catch{/* cleanupRequired remains visible */}
          throw Error('Drive account confirmation storage failed');
        }
      }
      case 'cloudDisconnect':return disconnect({forget:true});
      case 'cloudForgetPassword':{
        const stopping=automatic.stop();workflow?.cancel();syncSession?.runner.cancelReview();syncSession=null;
        const outcomes=await Promise.allSettled([stopping,rememberedStore?.clear()]);
        if(outcomes.some(x=>x.status==='rejected'))throw Error('Local password removal failed');
        return true;
      }
      case 'cloudList':return active().list();
      case 'cloudExport':return withPassword(m,password=>active().exportCloudBackup(password,m.selection));
      case 'cloudPreview':return withPassword(m,password=>{
        if(m.previewGeneration!==previewGeneration)throw Error('Backup preview cancelled');
        return active().preview(m.backupId,password,m.selection);
      });
      case 'cloudApply':{const applied=await active().apply(m.previewId,m.restoreToken===true);automatic.changed();return applied;}
      case 'cloudSyncRun':return automatic.status().enabled?automatic.runNow():withPassword(m,password=>runSync({...m,password}),r=>r.status==='synchronized');
      case 'cloudSyncEnable':{
        active();
        const accountId=account.status().account.id;
        const selection=Object.fromEntries(OPTIONAL_CATEGORIES.map(k=>[k,m.selection?.[k]===true]));
        return withPassword(m,password=>automatic.enable({accountId,password,selection}),r=>r.status==='synchronized');
      }
      case 'cloudSyncDisable':await automatic.stop();return true;
      case 'cloudSyncCancel':syncSession?.runner.cancelReview();return true;
      default:throw Error('Unknown cloud command');
    }
  }
  function dispatch(m){
    if(m.type==='cloudStatus')return initialized?status():enqueue(async()=>{await initialize();return status();});
    if(m.type==='cloudSyncDisable'){
      if(!initialized)return enqueue(async()=>{await initialize();return handle(m);});
      return automatic.stop().then(()=>true);
    }
    if(m.type==='cloudBegin'||m.type==='cloudDisconnect'){
      invalidatePreview();generation++;initialized=true;
      // Stop scheduling immediately, but do not let an unlock-store failure
      // skip the independent cleanup in handle().
      automatic.stop().catch(()=>{});
      return enqueue(()=>handle(m));
    }
    if(m.type==='cloudCancel'){invalidatePreview();return Promise.resolve(true);}
    if(m.type==='cloudPreview'){
      invalidatePreview();
      const attempt=previewGeneration;
      return enqueue(async()=>{await initialize();return handle({...m,previewGeneration:attempt});});
    }
    if(m.type==='cloudForgetPassword'){
      invalidatePreview();
      return enqueue(()=>handle(m)); // Local removal needs no Drive authorization.
    }
    return enqueue(async()=>{await initialize();return handle(m);});
  }
  return {dispatch,settingsChanged:()=>{
    if(initialized)automatic.changed();
    else enqueue(async()=>{await initialize();automatic.changed();}).catch(()=>{});
  }};
}
