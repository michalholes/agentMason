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
  if(!item)return {status:'unverified'};
  // An owner attestation and a unique discovery are both resolved identities;
  // the status keeps their provenance distinguishable in every outcome.
  return {status:item.source==='auto-discovery'?'discovered':'owner-attested',...item};
}

// Discovery is not a supervisor attestation: it records the conversation that
// the adapter matched uniquely for this agent key, and a later manual
// attestation always wins. It can never steal a conversation another agent
// already owns, and it never overwrites an owner-attested identity.
export async function recordDiscoveredIdentity(store,key,evidence){
  if(typeof key!=='string'||!/^([A-Za-z][A-Za-z0-9_-]{0,63})\/[A-Z]+-[0-9]+\/A[0-9]+$/.test(key))
    throw new Error('Invalid agent key');
  if(!evidence||typeof evidence.stableId!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(evidence.stableId)||
     typeof evidence.verifiedAt!=='string'||!Number.isFinite(Date.parse(evidence.verifiedAt)))
    throw new Error('Invalid discovered identity');
  await store.transact(state=>{
    if(!Object.hasOwn(state.agents,key))throw new Error('Unknown local agent');
    const identities=state.identities??{};
    const existing=identities[key];
    if(existing&&existing.source!=='auto-discovery')throw new Error('Owner attestation already recorded');
    if(Object.entries(identities).some(([other,item])=>other!==key&&item.stableId===evidence.stableId))
      throw new Error('Conversation identity already assigned');
    return {...state,identities:{...identities,
      [key]:{stableId:evidence.stableId,verifiedAt:evidence.verifiedAt,source:'auto-discovery'}}};
  });
}
