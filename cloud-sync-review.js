// In-memory review for one account and one category selection.
// The opaque ticket binds decisions to the exact reviewed state. No snapshot
// or credential value is returned to the dashboard or persisted.
export function createSyncReview(makeId=()=>crypto.randomUUID()){
  let pending=null;
  function cancel(){pending=null;}
  function decisions(snapshot,input={}){
    const supplied=input.ticket!==undefined||input.initialChoice!==undefined||Object.keys(input.choices||{}).length>0;
    if(!supplied){cancel();return {initialChoice:undefined,choices:{}};}
    const review=pending;cancel();
    if(!review||input.ticket!==review.ticket||JSON.stringify(snapshot)!==review.snapshot)return null;
    const initialChoice=review.decisions.initialChoice;
    const choices={...review.decisions.choices};
    if(input.initialChoice!==undefined&&(!review.initial||!['local','remote'].includes(input.initialChoice)))return null;
    for(const [key,value] of Object.entries(input.choices||{})){
      if(!review.keys.includes(key)||!['local','remote'].includes(value))return null;
      Object.defineProperty(choices,key,{value,enumerable:true,configurable:true,writable:true});
    }
    return {initialChoice:input.initialChoice??initialChoice,choices};
  }
  function issue(snapshot,plan,accepted){
    const ticket=makeId();
    pending={ticket,snapshot:JSON.stringify(snapshot),initial:plan.status==='initial-conflict',
      keys:(plan.conflicts||[]).filter(c=>c.kind!=='remote-category-missing').map(c=>c.key),
      decisions:structuredClone(accepted)};
    return ticket;
  }
  return {decisions,issue,cancel};
}
