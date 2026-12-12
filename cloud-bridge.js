import {manualDriveBackups,driveSyncJournal} from './drive-backups.js';
import {manualDriveWorkflow} from './drive-workflow.js';

import {createCloudSyncRunner} from './cloud-sync-runner.js';
import {OPTIONAL_CATEGORIES} from './cloud-configuration.js';
import {createAutomaticSync} from './cloud-auto-sync.js';

export const CLOUD_COMMANDS=new Set(['cloudStatus','cloudBegin','cloudConfirm','cloudDisconnect','cloudList','cloudExport','cloudPreview','cloudApply','cloudCancel','cloudSyncRun','cloudSyncCancel','cloudSyncEnable','cloudSyncDisable']);

// Cloud network requests are separate from the monitoring queue. The caller
// serializes local state reads and compare-and-commit with its existing worker.
export function createCloudBridge({account,readState,commitState,createSyncAdapter,unlockStore=null}){
  let queue=Promise.resolve(),workflow=null,syncSession=null,initialized=!unlockStore,generation=0;
  function connectWorkflow(){workflow=manualDriveWorkflow({drive:manualDriveBackups(account.authorizedFetch),readState,commitState});}
  async function reset(){const clearing=automatic.stop();workflow?.cancel();workflow=null;syncSession?.runner.cancelReview();syncSession=null;await clearing;}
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
      const saved=await unlockStore.read();
      if(saved&&current===generation){
        await account.resume(saved.accountId);
        if(current===generation){connectWorkflow();automatic.restore(saved);}
      }
    }catch(error){
      if(current===generation)await automatic.stop('reconnect-required');
    }finally{initialized=true;}
  }
  async function status(){
    const current=account.status();
    if(!current.account&&automatic.status().enabled)await automatic.stop('disconnected');
    return {...current,automatic:automatic.status()};
  }
  async function handle(m){
    switch(m.type){
      case 'cloudBegin':await reset();return account.begin();
      case 'cloudConfirm':{
        const confirmed=account.confirm(m.accountId);
        connectWorkflow();
        return confirmed;
      }
      case 'cloudDisconnect':await reset();return account.disconnect();
      case 'cloudList':return active().list();
      case 'cloudExport':return active().exportCloudBackup(m.password,m.selection);
      case 'cloudPreview':return active().preview(m.backupId,m.password,m.selection);
      case 'cloudApply':{const applied=await active().apply(m.previewId,m.restoreToken===true);automatic.changed();return applied;}
      case 'cloudSyncRun':return automatic.status().enabled?automatic.runNow():runSync(m);
      case 'cloudSyncEnable':{
        active();
        const accountId=account.status().account.id;
        const selection=Object.fromEntries(OPTIONAL_CATEGORIES.map(k=>[k,m.selection?.[k]===true]));
        return automatic.enable({accountId,password:m.password,selection});
      }
      case 'cloudSyncDisable':await automatic.stop();return true;
      case 'cloudSyncCancel':syncSession?.runner.cancelReview();return true;
      default:throw Error('Unknown cloud command');
    }
  }
  function dispatch(m){
    if(m.type==='cloudStatus')return initialized?status():enqueue(async()=>{await initialize();return status();});
    if(m.type==='cloudSyncDisable'){generation++;initialized=true;return automatic.stop().then(()=>true);}
    if(m.type==='cloudBegin'||m.type==='cloudDisconnect'){
      generation++;initialized=true;
      const clearing=automatic.stop();
      return enqueue(async()=>{await clearing;return handle(m);});
    }
    if(m.type==='cloudCancel'){workflow?.cancel();return Promise.resolve(true);}
    return enqueue(async()=>{await initialize();return handle(m);});
  }
  return {dispatch,settingsChanged:()=>{
    if(initialized)automatic.changed();
    else enqueue(async()=>{await initialize();automatic.changed();}).catch(()=>{});
  }};
}
