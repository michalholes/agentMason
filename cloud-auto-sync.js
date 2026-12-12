// Only explicit settings mutations can request an automatic configuration sync.
const SETTING_WRITES=new Set(['settings','profileSave','profileRemove','configurationImport','encryptedBackupImport','add','edit','remove','bulkAdd','clearHistory']);
export const isSyncSettingMutation=type=>SETTING_WRITES.has(type);

// Optional configuration synchronization. Recovery credentials exist only
// in the current worker session. A setting change queues work, not a poller.
export function createAutomaticSync({run,enqueue}){
  let session=null,dirty=false,queued=false,running=false,lastStatus='disabled';
  function stop(reason='disabled'){
    session=null;dirty=false;lastStatus=reason;
  }
  function status(){
    return {enabled:!!session,running,status:lastStatus,selection:session?{...session.selection}:null};
  }
  async function execute(active){
    dirty=false;running=true;lastStatus='synchronizing';
    try{
      const result=await run(active);
      if(session===active){
        if(result.status==='synchronized')lastStatus='synchronized';
        else stop(result.status);
      }
      return result;
    }catch(error){
      if(session===active)stop('error');
      throw error;
    }finally{
      running=false;schedule();
    }
  }
  function schedule(){
    if(!session||!dirty||queued||running)return;
    queued=true;
    enqueue(async()=>{
      queued=false;
      if(!session||!dirty||running)return;
      try{await execute(session);}catch{/* status records failure; no retry loop */}
    }).catch(()=>{queued=false;stop('error');});
  }
  async function enable({accountId,password,selection}){
    if(typeof accountId!=='string'||!accountId||typeof password!=='string'||!password)throw Error('Confirmed account and recovery password required');
    stop();
    session={accountId,password,selection:{...selection}};
    return execute(session);
  }
  async function runNow(){
    if(!session)throw Error('Automatic synchronization is not unlocked');
    return execute(session);
  }
  function changed(){
    if(!session)return;
    dirty=true;schedule();
  }
  return {enable,runNow,stop,status,changed};
}
