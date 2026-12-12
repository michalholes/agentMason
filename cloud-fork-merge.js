// Pure multi-head reconciliation. Only the worker should consume the merged
// payload; conflicts contain no token values or conversation contents.
import {inspectSyncJournal} from './cloud-sync-journal.js';
import {OPTIONAL_CATEGORIES,validateCloudConfiguration} from './cloud-configuration.js';

const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const parents=r=>r.parents??(r.parent===null?[]:[r.parent]);

export function forkAncestry(records){
  const graph=inspectSyncJournal(records);
  if(graph.status!=='fork')return {status:graph.status};
  const nodes=new Map(records.map(r=>[r.id,r]));
  let common=null;
  for(const id of graph.heads){
    const reached=new Set(),pending=[id];
    while(pending.length){
      const next=pending.pop();
      if(reached.has(next))continue;
      reached.add(next);
      for(const parent of parents(nodes.get(next)))pending.push(parent);
    }
    common=common===null?reached:new Set([...common].filter(x=>reached.has(x)));
  }
  // Common ancestry is closed under parent links. A common node with a
  // common child cannot be a maximal common ancestor.
  const nonmaximal=new Set();
  for(const id of common)for(const parent of parents(nodes.get(id)))nonmaximal.add(parent);
  const bases=[...common].filter(id=>!nonmaximal.has(id)).sort();
  return {status:'fork',heads:graph.heads,bases};
}

const eventKey=h=>JSON.stringify([h.at,h.agent,h.packageId,h.event]);
const eventMap=items=>{
  const result=new Map();
  for(const item of items){const key=eventKey(item);if(!result.has(key))result.set(key,[]);result.get(key).push(item);}
  return result;
};
const itemMap=items=>new Map(items.map(item=>[item.key,item]));

// A unique maximal common ancestor permits automatic three-/n-way merging.
// With no unique base, do not infer which divergent values are deletions or
// edits. Each divergence then requires an explicit head selection.
export function planForkMerge(records,choices={}){
  const ancestry=forkAncestry(records);
  if(ancestry.status!=='fork')return ancestry;
  const {heads,bases}=ancestry,nodes=new Map(records.map(r=>[r.id,r]));
  const base=bases.length===1?validateCloudConfiguration(nodes.get(bases[0]).payload):null;
  const candidates=heads.map(id=>({id,value:validateCloudConfiguration(nodes.get(id).payload)}));
  const conflicts=[],used=new Set();
  function resolve(path,before,entries,known){
    const first=entries[0]?.value;
    if(entries.every(e=>same(e.value,first)))return first;
    const changed=known?entries.filter(e=>!same(e.value,before)):entries;
    if(changed.length===0)return before;
    if(changed.every(e=>same(e.value,changed[0].value)))return changed[0].value;
    if(known&&object(before)&&changed.every(e=>object(e.value))){
      const keys=new Set([before,...changed.map(e=>e.value)].flatMap(Object.keys));
      return Object.fromEntries([...keys].map(key=>[key,resolve([...path,key],before[key],changed.map(e=>({id:e.id,value:e.value[key]})),true)]).filter(([,v])=>v!==undefined));
    }
    const key=JSON.stringify(path);
    const chosen=Object.hasOwn(choices,key)?entries.find(e=>e.id===choices[key]):undefined;
    if(chosen){used.add(key);return chosen.value;}
    const summary=value=>value===undefined?'absent':path[0]==='optional'?(path[1]==='githubToken'?(value?'present':'empty'):Array.isArray(value)?value.length:'present'):value;
    conflicts.push({key,category:path[0],options:entries.map(e=>({head:e.id,value:summary(e.value)}))});
    return before;
  }
  function mergeMap(path,before,entries,map,known){
    const old=map(before??[]),indexed=entries.map(e=>({id:e.id,values:map(e.value)}));
    const keys=new Set([...old.keys(),...indexed.flatMap(e=>[...e.values.keys()])]);
    const result=[];
    for(const key of keys){
      const value=resolve([...path,key],old.get(key),indexed.map(e=>({id:e.id,value:e.values.get(key)})),known);
      if(value!==undefined)result.push(value);
    }
    return result;
  }
  const prefs=Object.fromEntries(['language','theme'].map(key=>[key,resolve(['preference',key],base?.configuration.preferences[key],candidates.map(e=>({id:e.id,value:e.value.configuration.preferences[key]})),!!base)]));
  const profiles=mergeMap(['profile'],base?.configuration.profiles,candidates.map(e=>({id:e.id,value:e.value.configuration.profiles})),items=>new Map(items.map(p=>[p.id,p])),!!base);
  const optional={};
  for(const category of OPTIONAL_CATEGORIES){
    const entries=candidates.filter(e=>Object.hasOwn(e.value.optional,category)).map(e=>({id:e.id,value:e.value.optional[category]}));
    const known=!!base&&Object.hasOwn(base.optional,category),before=base?.optional[category];
    // Omission means not selected, never deletion of the entire category.
    if(!entries.length){if(known)optional[category]=before;continue;}
    const path=['optional',category];
    let value;
    if(known&&['inventory','statistics','history'].includes(category)){
      const history=category==='history';
      value=mergeMap(path,before,entries,history?eventMap:itemMap,true);
      if(history)value=value.flat().sort((a,b)=>b.at-a.at||eventKey(a).localeCompare(eventKey(b)));
    }else value=resolve(path,before,entries,known);
    if(value!==undefined)optional[category]=value;
  }
  // Reject choices unrelated to a conflict in this exact merge calculation.
  if(Object.keys(choices).some(key=>!used.has(key)))return {status:'invalid-fork-choice',heads,bases};
  if(conflicts.length)return {status:'fork-conflict',heads,bases,conflicts};
  try{
    const payload=validateCloudConfiguration({...candidates[0].value,configuration:{...candidates[0].value.configuration,profiles,preferences:prefs},optional});
    return {status:'ready',heads,bases,payload};
  }catch{return {status:'invalid-combination',heads,bases};}
}
