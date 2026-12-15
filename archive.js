// Local archive keeps the original agent, identity, counters and history.
import {chatKey} from './core.js';

export const isArchived=a=>a?.archivedAt!=null;
export const isAvailabilityArchived=a=>isArchived(a)&&a.archiveOrigin==='availability';
// An archived temporary draft pause retains its prior running intent. Explicit
// Pause must replace that intent just as it does for an open conversation.
export const canPauseAvailability=a=>isAvailabilityArchived(a)&&(a.mode==='running'||(a.mode==='paused'&&a.reason==='DRAFT_PRESENT'));
export const canArchive=a=>!!a&&!isArchived(a)&&a.mode==='stopped'&&!a.pending&&!a.dispatch;
export function archiveAgent(a,now=Date.now()){
  if(!canArchive(a))throw Error('Only stopped conversations can be archived');
  return {...a,archivedAt:now,archiveOrigin:'manual',mode:'stopped',state:'STOPPED',reason:'ARCHIVED'};
}
export function restoreAgent(a){
  if(!isArchived(a))throw Error('Conversation is not archived');
  if(isAvailabilityArchived(a))return restoreAvailability(a);
  const {archivedAt,archiveOrigin,...rest}=a;
  return {...rest,mode:'stopped',state:'STOPPED',reason:'USER'};
}

// The archive flag suspends monitoring; the underlying lifecycle is retained
// verbatim, including manual pauses/stops and unresolved execution evidence.
function restoreAvailability(a,tab){
  const {archivedAt,archiveOrigin,...rest}=a;
  const b={...rest,...(tab?{tabId:tab.id,url:tab.url}:{})};
  // Require ordinary fresh observation after returning, not a stale READY state.
  // Never clear pending review, reservation, consumed signals or uncertainty.
  if(b.mode==='running'&&!b.pending&&!b.dispatch)
    return {...b,state:'CHECKING',reason:'',lastCheck:0,readySince:null,readySignal:null};
  return b;
}

// Only a successful full tab inventory is evidence of absence. A pending
// navigation or an unresolved URL on the tracked tab is not absence.
export function reconcileAvailability(a,tabs,now=Date.now()){
  if(!Array.isArray(tabs)||(isArchived(a)&&!isAvailabilityArchived(a)))return a;
  const matches=tabs.filter(t=>chatKey(t.url)===a.key);
  const tab=matches.find(t=>t.id===a.tabId)||matches[0];
  if(tab)return isAvailabilityArchived(a)?restoreAvailability(a,tab):a;
  if(isAvailabilityArchived(a))return a;
  if(tabs.some(t=>chatKey(t.pendingUrl)===a.key||
    (t.id===a.tabId&&(!t.url||t.status==='loading'||t.discarded))||
    (!t.url&&!t.pendingUrl&&(t.status==='loading'||t.discarded))))return a;
  return {...a,archivedAt:now,archiveOrigin:'availability'};
}
