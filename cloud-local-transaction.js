// Storage transaction adapter. The caller must serialize transaction callbacks
// with all other writes to the extension state and provide a single atomic save.
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);

export function createLocalSyncAdapter({accountId,transaction,project,applyPayload}){
  if(typeof accountId!=='string'||!accountId.trim())throw Error('Account required');
  const baseOf=state=>(state.cloudSyncBases||[]).find(x=>x.accountId===accountId)?.envelope??null;
  async function check(state,request){
    if(!same(project(state),request.expectedLocal)||!same(baseOf(state),request.expectedBase))throw Error('Local synchronization state changed');
    const next=await applyPayload(state,request.localPayload);
    if(!same(project(next),request.localPayload))throw Error('Local synchronization plan cannot be applied exactly');
    return next;
  }
  return {
    readLocal:()=>transaction(state=>project(state)),
    readBase:()=>transaction(state=>baseOf(state)),
    prepareLocal:request=>transaction(async state=>{await check(state,request);return true;}),
    commitLocal:request=>transaction(async(state,save)=>{
      const next=await check(state,request);
      if(!request.encryptedBase||typeof request.encryptedBase!=='object')throw Error('Encrypted synchronization base required');
      const cloudSyncBases=(state.cloudSyncBases||[]).filter(x=>x.accountId!==accountId);
      cloudSyncBases.push({accountId,envelope:structuredClone(request.encryptedBase)});
      await save({...next,cloudSyncBases});
      return true;
    })
  };
}
