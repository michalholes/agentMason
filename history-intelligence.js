// Local history analysis: legacy records have no stable conversation or project ID.
// Attribution is inferred from the current inventory, never fabricated for removed
// or ambiguous records. Only fixed event vocabulary is exported.
import {projectId} from './profiles.js';
const known=new Set(['SIGNAL_SENT','sent','acknowledgeSent','SIGNAL_RESERVED',
  'USER_REVIEW','ADDED','AUTO_CONFIGURED','AUTO_REOPENED','ARCHIVED','RESTORED',
  'REMOVED','CONFIG_UPDATED','start','stop','pause','resume','cancel','prepare',
  'ALL start','ALL stop','ALL pause','ALL resume','AUTOMATION_ENABLED','AUTOMATION_DISABLED']);
const stateEvents=new Set(['GENERATING','READY','COOLDOWN','WAITING','AWAITING_GENERATION','STOPPED','PAUSED','MISSING','UNKNOWN','REVIEW','CHECKING']);
const safePackage=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(value)?value:'';
const validTime=value=>Number.isSafeInteger(value)&&value>=0&&value<=8640000000000000;
function eventKind(value){
  if(known.has(value))return value;
  if(typeof value==='string'){
    const state=value.split(':')[0];
    if(stateEvents.has(state))return state;
  }
  return 'OTHER';
}
function matchesProfile(a,p){
  const project=projectId(a.url),repo=a.config?.github?.repo?.toLowerCase();
  return project&&p.project?project===p.project:!!repo&&repo===p.github?.repo?.toLowerCase();
}
export function localHistory(history=[],agents=[],profiles=[]){
  return history.filter(h=>h&&validTime(h.at)).map(h=>{
    const candidates=safePackage(h.packageId)&&typeof h.agent==='string'&&h.agent?agents.filter(a=>a.config?.packageId===h.packageId&&a.config?.name===h.agent):[];
    const matched=candidates.length===1?profiles.filter(p=>matchesProfile(candidates[0],p)):[];
    const p=matched.length===1?matched[0]:null;
    return {at:h.at,packageId:safePackage(h.packageId),event:eventKind(h.event),
      projectId:p?.id||'',project:p?.name||'',attribution:p?'inferred':'unknown',
      identity:candidates.length===1&&candidates[0].id?candidates[0].id:null};
  }).sort((a,b)=>a.at-b.at);
}
export function selectHistory(rows,{project='',from=0,to=8640000000000000}={}){
  return rows.filter(r=>r.at>=from&&r.at<=to&&(!project||(project==='__unknown__'?!r.projectId:r.projectId===project)));
}
const confirmed=new Set(['SIGNAL_SENT','sent','acknowledgeSent']);
const interruptions=new Set(['start','stop','pause','resume','cancel','REMOVED','CONFIG_UPDATED','ARCHIVED','RESTORED','ALL start','ALL stop','ALL pause','ALL resume','AUTOMATION_DISABLED','STOPPED','PAUSED','MISSING','UNKNOWN']);
export function cycleStatistics(rows,filters={}){
  const selected=selectHistory(rows,filters),days=new Map(),pending=new Map(),busy=new Map(),intervals=[],observed=[];
  // Global boundaries must interrupt intervals even under a project filter.
  const boundaries=selectHistory(rows,{from:filters.from,to:filters.to}).filter(r=>r.event.startsWith('ALL ')||r.event==='AUTOMATION_DISABLED');
  const timeline=[...new Set([...selected,...boundaries])].sort((a,b)=>a.at-b.at);
  let confirmedSends=0,automatic=0,userConfirmed=0;
  for(const r of timeline){
    if(r.event.startsWith('ALL ')||r.event==='AUTOMATION_DISABLED'){pending.clear();busy.clear();continue;}
    const key=r.identity;
    if(confirmed.has(r.event)){
      confirmedSends++;
      if(r.event==='SIGNAL_SENT')automatic++;else userConfirmed++;
      const day=new Date(r.at).toISOString().slice(0,10);
      days.set(day,(days.get(day)||0)+1);
      if(key){
        busy.delete(key);
        const previous=pending.get(key);
        if(previous!=null&&r.at>previous)intervals.push(r.at-previous);
        pending.set(key,r.at);
      }
    }else if(key){
      if(interruptions.has(r.event)){pending.delete(key);busy.delete(key);}
      else if(r.event==='GENERATING'){if(!busy.has(key))busy.set(key,r.at);}
      else if(['READY','COOLDOWN'].includes(r.event)){
        const start=busy.get(key);if(start!=null&&r.at>start)observed.push(r.at-start);busy.delete(key);
      }else if(['WAITING','AWAITING_GENERATION','REVIEW','CHECKING'].includes(r.event))busy.delete(key);
    }
  }
  return {confirmedSends,automatic,userConfirmed,unknownProject:selected.filter(r=>confirmed.has(r.event)&&!r.projectId).length,
    daily:[...days].map(([day,count])=>({day,count})),inferredIntervals:intervals.length,
    meanInferredIntervalMs:intervals.length?intervals.reduce((sum,n)=>sum+n,0)/intervals.length:null,
    observedBusyIntervals:observed.length,meanObservedBusyMs:observed.length?observed.reduce((sum,n)=>sum+n,0)/observed.length:null};
}
// Escape spreadsheet formula prefixes (including after leading whitespace).
export function csvCell(value){
  let s=String(value??'');
  if(/^[\s\uFEFF]*[=+\-@]/.test(s)||/^[\t\r\n]/.test(s))s="'"+s;
  return '"'+s.replace(/"/g,'""')+'"';
}
export function historyCsv(rows,filters={}){
  // Export only explicit projected metadata, never raw history, identity, names
  // of conversations, prompts, configuration, URLs, credentials or reason text.
  const data=selectHistory(rows,filters).map(r=>[new Date(r.at).toISOString(),r.project,r.attribution,r.packageId,r.event]);
  return [['time_utc','project','project_attribution','package','event'],...data].map(row=>row.map(csvCell).join(',')).join('\r\n')+'\r\n';
}
