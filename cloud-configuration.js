import {chatKey,config} from './core.js';
import {exportConfiguration,validateConfiguration} from './portability.js';
import {encryptBackup,decryptBackup} from './encrypted-backup.js';

export const CLOUD_FORMAT='agentmason.cloud-configuration';
export const CLOUD_VERSION=1;
export const OPTIONAL_CATEGORIES=['githubToken','inventory','history','statistics'];
const record=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const text=x=>{if(typeof x!=='string')throw Error('Invalid cloud text');return x;};
const integer=x=>{if(!Number.isSafeInteger(x)||x<0)throw Error('Invalid cloud number');return x;};
const timestamp=x=>x===null?null:integer(x);
function unique(items,key){
  if(new Set(items.map(x=>x[key])).size!==items.length)throw Error('Duplicate cloud '+key);
  return items;
}
function list(value,project){
  if(!Array.isArray(value))throw Error('Invalid cloud collection');
  return value.map(project);
}
function conversation(raw){
  const key=chatKey(raw);
  if(!key)throw Error('Invalid cloud conversation URL');
  return key;
}
function inventoryItem(a){
  if(!record(a)||!record(a.config))throw Error('Invalid cloud inventory item');
  const key=conversation(a.url);
  if(a.key!==key)throw Error('Cloud inventory identity mismatch');
  const u=new URL(a.url);
  return {key,url:u.origin+u.pathname,config:config(a.config)};
}
function historyItem(h){
  if(!record(h))throw Error('Invalid cloud history item');
  return {at:integer(h.at),agent:text(h.agent),packageId:text(h.packageId),event:text(h.event)};
}
function statisticsItem(a){
  if(!record(a))throw Error('Invalid cloud statistics item');
  const key=conversation(a.key);
  if(key!==a.key)throw Error('Invalid cloud statistics identity');
  return {key,cycles:integer(a.cycles),lastSent:timestamp(a.lastSent)};
}
const projectors={
  githubToken:value=>text(value),
  inventory:value=>unique(list(value,inventoryItem),'key'),
  history:value=>list(value,historyItem),
  statistics:value=>unique(list(value,statisticsItem),'key')
};

// Portable statistics are informational snapshots, never live control state.
// An exact restored snapshot is overlaid only with subsequent local changes
// relative to the live baseline captured at restore/sync time.
export function projectLiveStatistics(state){
  return projectors.statistics(state.agents);
}
export function projectPortableStatistics(state){
  const live=projectLiveStatistics(state);
  const archived=projectors.statistics(state.restoredStatistics||[]);
  if(!Array.isArray(state.statisticsLiveBaseline)||!Array.isArray(state.statisticsPortableSnapshot)){
    return [...new Map([...live,...archived].map(item=>[item.key,item])).values()];
  }
  const baseline=new Map(projectors.statistics(state.statisticsLiveBaseline).map(item=>[item.key,item]));
  const current=new Map(live.map(item=>[item.key,item]));
  const result=new Map(projectors.statistics(state.statisticsPortableSnapshot).map(item=>[item.key,item]));
  for(const [key,old] of baseline){
    if(!current.has(key))result.delete(key);
    else if(JSON.stringify(old)!==JSON.stringify(current.get(key)))result.set(key,current.get(key));
  }
  for(const [key,item] of current)if(!baseline.has(key))result.set(key,item);
  return [...result.values()];
}

// The portable inventory may contain records that cannot become local
// monitored agents (e.g. another conversation with the same package).
// Preserve these records as metadata, never as active monitoring state.
export function projectLiveInventory(state){
  return projectors.inventory(state.agents);
}
export function projectPortableInventory(state){
  const live=projectLiveInventory(state);
  if(!Array.isArray(state.inventoryLiveBaseline)||!Array.isArray(state.inventoryPortableSnapshot))return live;
  const baseline=new Map(projectors.inventory(state.inventoryLiveBaseline).map(item=>[item.key,item]));
  const current=new Map(live.map(item=>[item.key,item]));
  const result=new Map(projectors.inventory(state.inventoryPortableSnapshot).map(item=>[item.key,item]));
  for(const [key,old] of baseline){
    if(!current.has(key))result.delete(key);
    else if(JSON.stringify(old)!==JSON.stringify(current.get(key)))result.set(key,current.get(key));
  }
  for(const [key,item] of current)if(!baseline.has(key))result.set(key,item);
  return [...result.values()];
}

export function projectCloudConfiguration(state,selection={}){
  const optional={};
  if(selection.githubToken===true)optional.githubToken=projectors.githubToken(state.token||'');
  if(selection.inventory===true)optional.inventory=projectPortableInventory(state);
  if(selection.history===true)optional.history=projectors.history(state.history);
  if(selection.statistics===true)optional.statistics=projectPortableStatistics(state);
  return {format:CLOUD_FORMAT,version:CLOUD_VERSION,configuration:exportConfiguration(state),optional};
}

export function validateCloudConfiguration(raw){
  if(!record(raw)||raw.format!==CLOUD_FORMAT||raw.version!==CLOUD_VERSION||!record(raw.optional))throw Error('Unsupported cloud configuration');
  const optional={};
  for(const key of OPTIONAL_CATEGORIES)if(Object.hasOwn(raw.optional,key))optional[key]=projectors[key](raw.optional[key]);
  return {format:CLOUD_FORMAT,version:CLOUD_VERSION,configuration:validateConfiguration(raw.configuration),optional};
}
export function describeCloudConfiguration(payload){
  const p=validateCloudConfiguration(payload);
  return {profiles:p.configuration.profiles.length,preferences:p.configuration.preferences,
    optional:Object.fromEntries(OPTIONAL_CATEGORIES.map(k=>[k,Object.hasOwn(p.optional,k)?(k==='githubToken'?'included':p.optional[k].length):null]))};
}
export async function encryptCloudConfiguration(state,selection,password){
  return encryptBackup(projectCloudConfiguration(state,selection),password);
}
export async function decryptCloudConfiguration(envelope,password){
  return validateCloudConfiguration(await decryptBackup(envelope,password));
}
