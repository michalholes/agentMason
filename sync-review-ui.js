// Convert trusted-worker review responses into explicit, unset choices.
// This module owns no credentials, I/O, or DOM state.
export function syncReviewFields(result){
  if(typeof result?.ticket!=='string'||!result.ticket)return [];
  if(result.status==='initial-conflict')return [{key:'initial',local:result.summary?.local,remote:result.summary?.remote}];
  if(result.status==='fork-conflict'&&Array.isArray(result.conflicts))return result.conflicts.map(c=>({key:c.key,category:c.category,options:c.options}));
  if(result.status!=='conflict'||!Array.isArray(result.conflicts))return [];
  return result.conflicts.map(c=>({key:c.key,category:c.category,local:c.local,remote:c.remote,blocked:c.kind==='remote-category-missing'}));
}
export function collectSyncChoices(result,values){
  const fields=syncReviewFields(result);
  if(!fields.length||fields.some(f=>f.blocked||!Object.hasOwn(values,f.key)||!(f.options?f.options.some(o=>o.head===values[f.key]):['local','remote'].includes(values[f.key]))))return null;
  if(result.status==='initial-conflict')return {ticket:result.ticket,initialChoice:values.initial};
  if(result.status==='fork-conflict')return {ticket:result.ticket,forkChoices:Object.fromEntries(fields.map(f=>[f.key,values[f.key]]))};
  return {ticket:result.ticket,choices:Object.fromEntries(fields.map(f=>[f.key,values[f.key]]))};
}
