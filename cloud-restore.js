import {newAgent} from './core.js';
import {packageKey} from './profiles.js';
import {previewConfiguration,applyConfiguration} from './portability.js';
import {OPTIONAL_CATEGORIES,projectCloudConfiguration,validateCloudConfiguration,projectPortableStatistics,projectLiveStatistics} from './cloud-configuration.js';

const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const eventKey=h=>JSON.stringify([h.at,h.agent,h.packageId,h.event]);

function planInventory(items,agents){
  const keys=new Set(agents.map(a=>a.key));
  const packages=new Set(agents.map(a=>packageKey(a.config)).filter(Boolean));
  const add=[],skipped=[];
  for(const item of items){
    const pkg=packageKey(item.config);
    const reason=keys.has(item.key)?'existing-conversation':pkg&&packages.has(pkg)?'existing-package':null;
    if(reason){skipped.push({key:item.key,name:item.config.name,reason});continue;}
    add.push(item);keys.add(item.key);if(pkg)packages.add(pkg);
  }
  return {add,skipped};
}
function planHistory(incoming,existing){
  const counts=new Map();
  for(const h of existing){const k=eventKey(h);counts.set(k,(counts.get(k)||0)+1);}
  const add=[];
  for(const h of incoming){
    const k=eventKey(h),n=counts.get(k)||0;
    if(n)counts.set(k,n-1);else add.push(h);
  }
  return add;
}
function snapshotStatistics(incoming,existing){
  const result=new Map(existing.map(x=>[x.key,x]));
  for(const x of incoming)result.set(x.key,x);
  return [...result.values()];
}

// A restore is prepared in memory and applied only following explicit user
// confirmation. The caller must commit it inside its existing storage transaction.
export function prepareCloudRestore(raw,state,selection={}){
  const payload=validateCloudConfiguration(raw),chosen={};
  for(const key of OPTIONAL_CATEGORIES)if(selection[key]===true&&Object.hasOwn(payload.optional,key))chosen[key]=true;
  const projected=projectCloudConfiguration(state,chosen);
  const archived=structuredClone(state.restoredStatistics||[]);
  const before=previewConfiguration(payload.configuration,state);
  const changes={configuration:before.changes,optional:{}};
  const items=payload.optional;
  if(chosen.githubToken)changes.optional.githubToken=items.githubToken===state.token?'unchanged':items.githubToken?(state.token?'replace':'add'):'remove';
  if(chosen.inventory){
    const p=planInventory(items.inventory,state.agents);
    changes.optional.inventory={add:p.add.map(x=>({key:x.key,name:x.config.name})),skipped:p.skipped};
  }
  if(chosen.history)changes.optional.history={add:planHistory(items.history,state.history).length};
  if(chosen.statistics)changes.optional.statistics={before:archived,after:snapshotStatistics(items.statistics,archived)};
  function apply(current,now=Date.now()){
    // Check portable fields, not transient runtime state. No credential value
    // leaves this closure through the preview.
    const currentProjection=projectCloudConfiguration(current,chosen);
    // Live counters are not an input to archived statistics restoration.
    const relevant=x=>({...x,optional:Object.fromEntries(Object.entries(x.optional).filter(([k])=>k!=='statistics'))});
    if(!same(relevant(projected),relevant(currentProjection))||
       (chosen.statistics&&!same(archived,current.restoredStatistics||[])))throw Error('Configuration changed; preview again');
    const next=applyConfiguration(payload.configuration,current,before.revision);
    if(chosen.githubToken)next.token=items.githubToken;
    if(chosen.inventory){
      const p=planInventory(items.inventory,current.agents);
      next.agents=[...current.agents,...p.add.map(x=>newAgent(x.url,null,x.config,now))];
    }
    if(chosen.history)next.history=[...current.history,...planHistory(items.history,current.history)].sort((a,b)=>b.at-a.at);
    // Restored counters are informational snapshots, not live cycle controls.
    if(chosen.statistics){
      next.restoredStatistics=snapshotStatistics(items.statistics,current.restoredStatistics||[]);
      next.statisticsPortableSnapshot=snapshotStatistics(items.statistics,projectPortableStatistics(current));
      next.statisticsLiveBaseline=projectLiveStatistics(next);
    }
    return next;
  }
  return {changes,apply};
}
