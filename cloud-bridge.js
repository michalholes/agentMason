import {manualDriveBackups} from './drive-backups.js';
import {manualDriveWorkflow} from './drive-workflow.js';

export const CLOUD_COMMANDS=new Set(['cloudStatus','cloudBegin','cloudConfirm','cloudDisconnect','cloudList','cloudExport','cloudPreview','cloudApply','cloudCancel']);

// Cloud network requests are separate from the monitoring queue. The caller
// serializes local state reads and compare-and-commit with its existing worker.
export function createCloudBridge({account,readState,commitState}){
  let queue=Promise.resolve(),workflow=null;
  function reset(){workflow?.cancel();workflow=null;}
  function active(){
    if(!account.status().account||!workflow)throw Error('Connect and confirm a Drive account first');
    return workflow;
  }
  async function handle(m){
    switch(m.type){
      case 'cloudBegin':reset();return account.begin();
      case 'cloudConfirm':{
        const confirmed=account.confirm(m.accountId);
        workflow=manualDriveWorkflow({drive:manualDriveBackups(account.authorizedFetch),readState,commitState});
        return confirmed;
      }
      case 'cloudDisconnect':reset();return account.disconnect();
      case 'cloudList':return active().list();
      case 'cloudExport':return active().exportCloudBackup(m.password,m.selection);
      case 'cloudPreview':return active().preview(m.backupId,m.password,m.selection);
      case 'cloudApply':return active().apply(m.previewId,m.restoreToken===true);
      default:throw Error('Unknown cloud command');
    }
  }
  function dispatch(m){
    if(m.type==='cloudStatus')return Promise.resolve(account.status());
    if(m.type==='cloudCancel'){workflow?.cancel();return Promise.resolve(true);}
    const p=queue.then(()=>handle(m));queue=p.catch(()=>{});return p;
  }
  return {dispatch};
}
