import {newAgent} from './core.js';
import {packageKey,projectId,packageFromTitle} from './profiles.js';
import {previewConfiguration,applyConfiguration} from './portability.js';
import {OPTIONAL_CATEGORIES,projectCloudConfiguration,validateCloudConfiguration,projectPortableStatistics,projectLiveStatistics,projectPortableInventory,projectLiveInventory} from './cloud-configuration.js';

const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const eventKey=h=>JSON.stringify([h.at,h.agent,h.packageId,h.event]);

// Leave auto-start candidates available to the existing registration scan.
 // It alone checks actual open tabs, profile/title uniqueness and GitHub READY.
function autoStartCandidate(item,profiles){
  return profiles.some(p=>p.autoRegister===true&&p.autoStart===true&&p.project&&
    p.project===projectId(item.url)&&p.github.repo.toLowerCase()===item.config.github.repo.toLowerCase()&&
    packageFromTitle(item.config.packageId,p)===item.config.packageId);
}
function planInventory(items,agents,profiles,excluded=[]){
  const keys=new Set(agents.map(a=>a.key));
  const packages=new Set(agents.map(a=>packageKey(a.config)).filter(Boolean));
  const add=[],deferred=[],skipped=[];
  for(const item of items){
    const pkg=packageKey(item.config);
    const reason=keys.has(item.key)?'existing-conversation':pkg&&packages.has(pkg)?'existing-package':null;
    if(reason){skipped.push({key:item.key,name:item.config.name,reason});continue;}
    if(autoStartCandidate(item,profiles)&&!excluded.includes(item.key)){deferred.push(item);keys.add(item.key);continue;}
    add.push(item);keys.add(item.key);if(pkg)packages.add(pkg);
  }
  return {add,deferred,skipped};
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
export function prepareCloudRestore(raw,state,selection={},options={}){
  const payload=validateCloudConfiguration(raw),chosen={};
  for(const key of OPTIONAL_CATEGORIES)if(selection[key]===true&&Object.hasOwn(payload.optional,key))chosen[key]=true;
  const projected=projectCloudConfiguration(state,chosen);
  const archived=structuredClone(state.restoredStatistics||[]);
  const before=previewConfiguration(payload.configuration,state);
  const effectiveProfiles=options.exactProfiles===true?payload.configuration.profiles:applyConfiguration(payload.configuration,state,before.revision).profiles;
  const changes={configuration:before.changes,optional:{}};
  const items=payload.optional;
  if(chosen.githubToken)changes.optional.githubToken=items.githubToken===state.token?'unchanged':items.githubToken?(state.token?'replace':'add'):'remove';
  const inventoryPlan=chosen.inventory?planInventory(items.inventory,state.agents,effectiveProfiles,state.registrationExcluded):null;
  const relevantExclusions=current=>items.inventory.filter(item=>(current.registrationExcluded||[]).includes(item.key)).map(item=>item.key);
  const exclusions=chosen.inventory?relevantExclusions(state):null;
  if(chosen.inventory){
    const p=inventoryPlan;
    changes.optional.inventory={add:p.add.map(x=>({key:x.key,name:x.config.name})),deferred:p.deferred.map(x=>({key:x.key,name:x.config.name})),skipped:p.skipped};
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
    const currentInventoryPlan=chosen.inventory?planInventory(items.inventory,current.agents,effectiveProfiles,current.registrationExcluded):null;
    // The portable projection may hide differences in local ownership and
    // exclusions. Reject changes to the confirmed plan before creating agents.
    if(chosen.inventory&&(!same(inventoryPlan,currentInventoryPlan)||!same(exclusions,relevantExclusions(current))))throw Error('Configuration changed; preview again');
    const next=applyConfiguration(payload.configuration,current,before.revision);
    if(chosen.githubToken)next.token=items.githubToken;
    if(chosen.inventory){
      const p=currentInventoryPlan;
      next.agents=[...current.agents,...p.add.map(x=>newAgent(x.url,null,x.config,now))];
      if(p.deferred.length||Array.isArray(current.inventoryPortableSnapshot)){
        const existing=projectPortableInventory(current);
        const inventory=new Map(existing.map(item=>[item.key,item]));
        for(const item of [...p.add,...p.deferred])inventory.set(item.key,item);
        next.inventoryPortableSnapshot=[...inventory.values()];
        next.inventoryLiveBaseline=projectLiveInventory(next);
      }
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
