import {validateConfiguration} from './portability.js';
import {mergeConfiguration} from './cloud-merge.js';

const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);

// Pure planning: no local writes, uploads, credentials, timers or auth.
// The caller must bind the plan to the selected account and exact remote
// revision, and revalidate both the local and remote state before committing.
export function planConfigurationSync({enabled,base=null,local,remote=null,initialChoice,choices={}}){
  if(enabled!==true)return {status:'disabled'};
  const l=validateConfiguration(local);
  const b=base===null?null:validateConfiguration(base);
  const r=remote===null?null:validateConfiguration(remote);
  if(!r){
    if(b)return {status:'remote-missing',configuration:null};
    return {status:'ready',configuration:l,upload:true,applyLocal:false};
  }
  if(!b){
    if(same(l,r))return {status:'ready',configuration:l,upload:false,applyLocal:false};
    if(initialChoice!=='local'&&initialChoice!=='remote')return {status:'initial-conflict',configuration:null};
    return {status:'ready',configuration:initialChoice==='local'?l:r,upload:initialChoice==='local',applyLocal:initialChoice==='remote'};
  }
  let merged;
  try{merged=mergeConfiguration(b,l,r,choices);}
  catch{
    // Individually valid changes may be invalid in combination, e.g.
    // independently editing two mutually exclusive status-map categories.
    return {status:'invalid-combination',configuration:null};
  }
  if(merged.conflicts.length)return {status:'conflict',configuration:null,conflicts:merged.conflicts};
  return {status:'ready',configuration:merged.configuration,upload:!same(merged.configuration,r),applyLocal:!same(merged.configuration,l)};
}
