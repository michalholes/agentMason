// Only explicit settings mutations can request an automatic configuration sync.
const SETTING_WRITES=new Set(['settings','profileSave','profileRemove','configurationImport','encryptedBackupImport','add','edit','remove','bulkAdd','clearHistory']);
export const isSyncSettingMutation=type=>SETTING_WRITES.has(type);

// Optional configuration synchronization. Recovery credentials exist only
// in trusted browser-session memory. A setting change queues work, not a poller.
export function createAutomaticSync({run,enqueue,unlockStore=null}){
  let session=null,dirty=false,queued=false,running=false,lastStatus='disabled';
  let storageQueue=Promise.resolve();
  function store(fn){const p=storageQueue.then(fn);storageQueue=p.catch(()=>{});return p;}
  function stop(reason='disabled'){
    session=null;dirty=false;lastStatus=reason;
    return unlockStore?store(()=>unlockStore.clear()):Promise.resolve();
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
        else await stop(result.status);
      }
      return result;
    }catch(error){
      if(session===active)await stop('error');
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
    }).catch(()=>{queued=false;stop('error').catch(()=>{});});
  }
  async function enable({accountId,password,selection}){
    if(typeof accountId!=='string'||!accountId||typeof password!=='string'||Array.from(password).length<8)throw Error('Confirmed account and recovery password required');
    const clearing=stop();
    const active={accountId,password,selection:{...selection}};
    session=active;
    try{
      await clearing;
      if(session!==active)return {status:'disabled'};
      const result=await execute(active);
      if(result.status==='synchronized'&&session===active&&unlockStore){
        await store(()=>session===active?unlockStore.save(active):undefined);
      }
      return result;
    }catch(error){
      if(session===active)await stop('error');
      throw error;
    }
  }
  function restore(saved){
    session={accountId:saved.accountId,password:saved.password,selection:{...saved.selection}};
    dirty=false;lastStatus='unlocked';
  }
  async function runNow(){
    if(!session)throw Error('Automatic synchronization is not unlocked');
    return execute(session);
  }
  function changed(){
    if(!session)return;
    dirty=true;schedule();
  }
  return {enable,restore,runNow,stop,status,changed};
}
