import {projectLiveStatistics,projectLiveInventory} from './cloud-configuration.js';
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

// Compose the existing validated restore implementation with the exact settings
// semantics required for a resolved synchronization plan (rather than the
// additive profile semantics of a standalone manual restore).
export function applyResolvedSyncState({state,payload,prepareRestore}){
  const selection=Object.fromEntries(Object.keys(payload.optional).map(key=>[key,true]));
  const restored=prepareRestore(payload,state,selection,{exactProfiles:true}).apply(state);
  return {...restored,profiles:structuredClone(payload.configuration.profiles),
    language:payload.configuration.preferences.language,theme:payload.configuration.preferences.theme,
    ...(Object.hasOwn(payload.optional,'history')?{history:structuredClone(payload.optional.history)}:{}),
    ...(Object.hasOwn(payload.optional,'inventory')?{
      inventoryPortableSnapshot:structuredClone(payload.optional.inventory),
      inventoryLiveBaseline:projectLiveInventory(restored)
    }:{}),
    ...(Object.hasOwn(payload.optional,'statistics')?{
      restoredStatistics:structuredClone(payload.optional.statistics),
      statisticsPortableSnapshot:structuredClone(payload.optional.statistics),
      statisticsLiveBaseline:projectLiveStatistics(restored)
    }:{})};
}
