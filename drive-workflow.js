import {createLocalBackup,readLocalBackup,previewLocalBackup,applyLocalBackup} from './local-backup.js';

// One instance per explicitly authorized Drive account. The worker must serialize
// state reads/commits with its existing storage queue. No OAuth tokens/passwords
// are persisted by this workflow; only the decrypted pending preview is held in memory.
export function manualDriveWorkflow({drive,readState,commitState}){
  let pending=null,generation=0;
  function cancel(){generation++;pending=null;}
  async function exportBackup(password,includeToken=false){
    const state=await readState();
    const envelope=await createLocalBackup(state,password,includeToken===true);
    return drive.exportBackup(envelope);
  }
  async function preview(id,password){
    cancel();
    const attempt=generation;
    const envelope=await drive.importBackup(id);
    const payload=await readLocalBackup(envelope,password);
    const state=await readState();
    if(attempt!==generation)throw Error('Backup preview cancelled');
    const result=previewLocalBackup(payload,state);
    const previewId=crypto.randomUUID();
    pending={previewId,payload,revision:result.revision,previousToken:state.token};
    return {previewId,changes:result.changes};
  }
  async function apply(previewId,restoreToken=false){
    if(!pending||pending.previewId!==previewId)throw Error('Backup preview expired; preview again');
    const p=pending,attempt=generation;
    pending=null;
    const state=await readState();
    if(attempt!==generation)throw Error('Backup preview cancelled');
    if(state.token!==p.previousToken)throw Error('Configuration changed; preview again');
    const next=applyLocalBackup(p.payload,state,p.revision,restoreToken===true);
    await commitState(state,next);
    return true;
  }
  return {list:()=>drive.list(),exportBackup,preview,apply,cancel};
}
