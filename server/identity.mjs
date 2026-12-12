// Local operator attestation, not automatic discovery or execution.
export async function recordIdentity(store,key,evidence){
  if(typeof key!=='string'||!/^([A-Za-z][A-Za-z0-9_-]{0,63})\/[A-Z]+-[0-9]+\/A[0-9]+$/.test(key))
    throw new Error('Invalid agent key');
  if(!evidence||evidence.supervisorVerified!==true||
     typeof evidence.stableId!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(evidence.stableId)||
     typeof evidence.verifiedAt!=='string'||!Number.isFinite(Date.parse(evidence.verifiedAt)))
    throw new Error('Manual identity attestation required');
  await store.transact(state=>{
    if(!Object.hasOwn(state.agents,key))throw new Error('Unknown local agent');
    const identities=state.identities??{};
    if(Object.entries(identities).some(([other,item])=>other!==key&&item.stableId===evidence.stableId))
      throw new Error('Conversation identity already assigned');
    state.identities={...identities,[key]:{stableId:evidence.stableId,verifiedAt:evidence.verifiedAt,source:'manual-supervisor'}};
    return state;
  });
}
export function localIdentity(state,key){
  const item=state.identities&&Object.hasOwn(state.identities,key)?state.identities[key]:null;
  return item?{status:'owner-attested',...item}:{status:'unverified'};
}
