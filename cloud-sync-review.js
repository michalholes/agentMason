// In-memory review for one account and one category selection.
// The opaque ticket binds decisions to the exact reviewed state. No snapshot
// or credential value is returned to the dashboard or persisted.
export function createSyncReview(makeId=()=>crypto.randomUUID()){
  let pending=null;
  function cancel(){pending=null;}
  function decisions(snapshot,input={}){
    const supplied=input.ticket!==undefined||input.initialChoice!==undefined||Object.keys(input.choices||{}).length>0||Object.keys(input.forkChoices||{}).length>0;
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
    const forkChoices={...review.decisions.forkChoices};
    for(const [key,value] of Object.entries(input.forkChoices||{})){
      if(!review.forkOptions.some(option=>option.key===key&&option.heads.includes(value)))return null;
      Object.defineProperty(forkChoices,key,{value,enumerable:true,configurable:true,writable:true});
    }
    return {initialChoice:input.initialChoice??initialChoice,choices,...(Object.keys(forkChoices).length?{forkChoices}:{})};
  }
  function issue(snapshot,plan,accepted){
    const ticket=makeId();
    pending={ticket,snapshot:JSON.stringify(snapshot),initial:plan.status==='initial-conflict',
      keys:plan.status==='conflict'?(plan.conflicts||[]).filter(c=>c.kind!=='remote-category-missing').map(c=>c.key):[],
      forkOptions:plan.status==='fork-conflict'?(plan.conflicts||[]).map(c=>({key:c.key,heads:c.options.map(o=>o.head)})):[],
      decisions:structuredClone(accepted)};
    return ticket;
  }
  return {decisions,issue,cancel};
}
