// Optional configuration-only synchronization. Recovery credentials exist only
// in the current worker session. A setting change queues work, not a poller.
export function createAutomaticSync({run,enqueue}){
  let session=null,dirty=false,queued=false,running=false,lastStatus='disabled';
  function stop(reason='disabled'){
    session=null;dirty=false;lastStatus=reason;
  }
  function status(){
    return {enabled:!!session,running,status:lastStatus,selection:session?{...session.selection}:null};
  }
  function schedule(){
    if(!session||!dirty||queued||running)return;
    queued=true;
    enqueue(async()=>{
      queued=false;
      if(!session||!dirty||running)return;
      const active=session;
      dirty=false;running=true;lastStatus='synchronizing';
      try{
        const result=await run(active);
        if(session!==active)return;
        if(result.status!=='synchronized')stop(result.status);
        else lastStatus='synchronized';
      }catch{
        if(session===active)stop('error');
      }finally{
        running=false;schedule();
      }
    }).catch(()=>{queued=false;stop('error');});
  }
  async function enable({accountId,password,selection}){
    if(typeof accountId!=='string'||!accountId||typeof password!=='string'||!password)throw Error('Confirmed account and recovery password required');
    stop();
    const active={accountId,password,selection:{...selection}};
    session=active;running=true;lastStatus='synchronizing';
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
  function changed(){
    if(!session)return;
    dirty=true;schedule();
  }
  return {enable,stop,status,changed};
}
