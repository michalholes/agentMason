import {OPTIONAL_CATEGORIES,validateCloudConfiguration} from './cloud-configuration.js';
import {planConfigurationSync} from './cloud-sync-plan.js';

const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const has=(x,key)=>Object.hasOwn(x,key);
const describe=(category,value)=>value===undefined?'absent':category==='githubToken'?(value?'present':'empty'):Array.isArray(value)?value.length:'present';
const keyForEvent=h=>JSON.stringify([h.at,h.agent,h.packageId,h.event]);

// Plans encrypted-payload synchronization after decryption. Keep full payloads
// in the trusted worker; only the redacted conflicts are suitable for the UI.
export function planCloudPayloadSync({enabled,base=null,local,remote=null,initialChoice,choices={}}){
  if(enabled!==true)return {status:'disabled'};
  const l=validateCloudConfiguration(local);
  const b=base===null?null:validateCloudConfiguration(base);
  const r=remote===null?null:validateCloudConfiguration(remote);
  const config=planConfigurationSync({enabled:true,base:b?.configuration??null,local:l.configuration,remote:r?.configuration??null,initialChoice,choices});
  if(config.status!=='ready')return {status:config.status,...(config.conflicts?{conflicts:config.conflicts}:{})};
  const conflicts=[],localOptional={},remoteOptional={},commonOptional={};
  function resolve(category,key,before,left,right,common){
    if(same(left,right))return left;
    if(common&&same(left,before))return right;
    if(common&&same(right,before))return left;
    const choice=has(choices,key)?choices[key]:null;
    if(choice==='local')return left;
    if(choice==='remote')return right;
    conflicts.push({key,category,kind:common?'concurrent-edit':'initial-choice',
      local:describe(category,left),remote:describe(category,right)});
    return undefined;
  }
  function mergeEntries(category,before,left,right,identity){
    const maps=[before,left,right].map(items=>new Map(items.map(item=>[identity(item),item])));
    const keys=new Set(maps.flatMap(m=>[...m.keys()]));
    const out=[];
    for(const id of keys){
      const entry=resolve(category,'optional:'+category+':'+id,...maps.map(m=>m.get(id)),true);
      if(entry!==undefined)out.push(entry);
    }
    return out;
  }
  function mergeHistory(before,left,right){
    const maps=[before,left,right].map(items=>{
      const m=new Map();for(const item of items){const key=keyForEvent(item);m.set(key,[...(m.get(key)||[]),item]);}return m;
    });
    const keys=new Set(maps.flatMap(m=>[...m.keys()]));
    const out=[];
    for(const id of keys){
      const entry=resolve('history','optional:history:'+id,...maps.map(m=>m.get(id)),true);
      if(entry!==undefined)out.push(...entry);
    }
    return out.sort((a,b)=>b.at-a.at||keyForEvent(a).localeCompare(keyForEvent(b)));
  }
  for(const category of OPTIONAL_CATEGORIES){
    const left=l.optional[category],right=r?.optional[category],before=b?.optional[category];
    // An unselected local category is neither exported nor restored. Preserve
    // previously stored remote categories instead of deleting them on deselection.
    if(!has(l.optional,category)){
      if(r&&has(r.optional,category))remoteOptional[category]=right;
      continue;
    }
    if(!r||!has(r.optional,category)){
      if(b&&has(b.optional,category)){
        // An omitted category is not a deletion instruction. Resolve selection
        // explicitly in the account settings, not as an empty credential/list.
        conflicts.push({key:'optional:'+category,category,kind:'remote-category-missing',
          local:describe(category,left),remote:'absent'});
        continue;
      }
      localOptional[category]=remoteOptional[category]=commonOptional[category]=left;
      continue;
    }
    const common=!!b&&has(b.optional,category);
    let value;
    if(same(left,right))value=left;
    else if(common&&same(left,before))value=right;
    else if(common&&same(right,before))value=left;
    else if(common&&['inventory','statistics'].includes(category))value=mergeEntries(category,before,left,right,x=>x.key);
    else if(common&&category==='history')value=mergeHistory(before,left,right);
    else value=resolve(category,'optional:'+category,before,left,right,common);
    if(value!==undefined)localOptional[category]=remoteOptional[category]=commonOptional[category]=value;
  }
  if(conflicts.length)return {status:'conflict',conflicts};
  const localPayload=validateCloudConfiguration({...l,configuration:config.configuration,optional:localOptional});
  const remotePayload=validateCloudConfiguration({...l,configuration:config.configuration,optional:remoteOptional});
  const commonBase=validateCloudConfiguration({...l,configuration:config.configuration,optional:commonOptional});
  return {status:'ready',localPayload,remotePayload,commonBase,upload:!r||!same(remotePayload,r),applyLocal:!same(localPayload,l)};
}
