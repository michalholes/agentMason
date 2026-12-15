// Observational metadata only; never used to determine continuation eligibility.
export const DEFAULT_DIAGNOSTICS={inactivityMinutes:15,generationMinutes:30};
export function diagnosticSettings(raw={}){
  const read=(value,fallback)=>typeof value==='number'&&Number.isFinite(value)&&value>=0?Math.floor(value):fallback;
  return {inactivityMinutes:read(raw?.inactivityMinutes,DEFAULT_DIAGNOSTICS.inactivityMinutes),generationMinutes:read(raw?.generationMinutes,DEFAULT_DIAGNOSTICS.generationMinutes)};
}
export function tabHealth(tab){
  return !tab?'unavailable':tab.discarded?'discarded':tab.status==='loading'?'loading':'available';
}
// Only fixed category/reason pairs are accepted. Legacy/malformed observations
// retain an explicit unknown rather than leaking arbitrary probe values.
export function observeAlertDiagnostic(probe,now=Date.now()){
  if(probe?.kind!=='blocked'||probe.reason!=='UI_ALERT')return null;
  const o=probe.alertObservation;
  const pairs=[['blocking-dialog','alert-dialog'],['blocking-dialog','modal-dialog'],
    ['approval-control','explicit-approval-control'],['alert','ambiguous-alert']];
  const pair=pairs.find(([category,reason])=>o?.category===category&&o?.blockingReason===reason);
  return {category:pair?.[0]??'unknown',blockingReason:pair?.[1]??'unknown',checkedAt:now};
}
export function observeDiagnostic(previous,tab,probe,now=Date.now()){
  const p=previous||{},health=tabHealth(tab);
  if(health!=='available'||!['idle','busy','blocked'].includes(probe?.kind)){
    return {...p,tabHealth:health,lastProbeKind:probe?.kind??null,busySince:null,idleSince:null,observedCount:null};
  }
  const count=Number.isFinite(probe.diagnosticCount)?probe.diagnosticCount:null;
  const continuous=p.tabHealth==='available'&&p.lastProbeKind===probe.kind;
  const alertObservation=observeAlertDiagnostic(probe,now);
  return {tabHealth:health,lastSuccessfulCheck:now,lastProbeKind:probe.kind,observedCount:count,
    ...(alertObservation?{alertObservation}:{}),
    busySince:probe.kind==='busy'?(continuous?p.busySince??now:now):null,
    idleSince:probe.kind==='idle'?(continuous&&p.observedCount===count?p.idleSince??now:now):null};
}
export function diagnosticAlerts(agent,settings,health,now=Date.now()){
  const d=agent.diagnostics||{},s=diagnosticSettings(settings),alerts=[];
  if(health==='unavailable')alerts.push('TAB_UNAVAILABLE');
  else if(health==='discarded')alerts.push('TAB_DISCARDED');
  else if(health==='loading')alerts.push('TAB_LOADING');
  else if(d.lastProbeKind==='unknown')alerts.push('PROBE_UNAVAILABLE');
  if(agent.mode!=='running'||health!=='available'||d.tabHealth!=='available')return alerts;
  if(s.generationMinutes>0&&d.lastProbeKind==='busy'&&Number.isFinite(d.busySince)&&now-d.busySince>=s.generationMinutes*60000)alerts.push('LONG_GENERATION');
  if(s.inactivityMinutes>0&&d.lastProbeKind==='idle'&&Number.isFinite(d.idleSince)&&now-d.idleSince>=s.inactivityMinutes*60000)alerts.push('INACTIVITY');
  return alerts;
}

// A draft pause is an execution state; observations here only describe it.
// Missing/ambiguous checks cannot prove the draft has disappeared.
export function isDraftPaused(agent){
  return agent?.archivedAt==null&&agent?.mode==='paused'&&agent?.reason==='DRAFT_PRESENT';
}
export function draftObservationDue(agent,force=false,now=Date.now()){
  return isDraftPaused(agent)&&(force||now-(agent.diagnostics?.draftObservation?.checkedAt??agent.lastCheck??0)>=agent.config.interval*1000);
}
export function observeDraftDiagnostic(previous,tab,probe,now=Date.now()){
  const health=tabHealth(tab);
  let status='unverified';
  if(health==='available'){
    if(probe?.kind==='blocked'&&probe.reason==='DRAFT_PRESENT')status='present';
    else if(probe?.kind==='blocked'&&probe.reason==='UI_ALERT')status='alert';
    else if(['idle','busy'].includes(probe?.kind)&&probe.draftAbsent===true)status='cleared';
  }
  return {...observeDiagnostic(previous,tab,probe,now),draftObservation:{status,checkedAt:now}};
}
export function draftObservationLabel(agent,health){
  if(!isDraftPaused(agent))return null;
  if(health!=='available')return 'DRAFT_OBSERVATION_UNVERIFIED';
  const status=agent.diagnostics?.draftObservation?.status;
  return ({present:'DRAFT_PRESENT',cleared:'DRAFT_OBSERVATION_CLEARED',alert:'DRAFT_OBSERVATION_ALERT',unverified:'DRAFT_OBSERVATION_UNVERIFIED'})[status]??'DRAFT_OBSERVATION_PENDING';
}

// Store only allowlisted categorical observations; no artifact or transcript data.
export function observeResponseDiagnostic(tab,probe){
  const o=tabHealth(tab)==='available'&&probe?.kind==='idle'?probe.responseObservation:null;
  return {body:['observed','missing'].includes(o?.body)?o.body:'unknown',
    artifact:['observed','not-observed'].includes(o?.artifact)?o.artifact:'unknown',
    signalUnverified:tabHealth(tab)==='available'&&probe?.kind==='idle'&&typeof probe.signalReason==='string'&&
      probe.signalReason.startsWith('SIGNAL_')&&probe.signalReason!=='SIGNAL_LAST_TURN_USER'};
}
export function responseDiagnosticLabels(agent,health){
  if(agent?.archivedAt!=null||agent?.mode!=='running'||['CHECKING','GENERATING'].includes(agent.state))return [];
  if(health!=='available')return ['RESPONSE_OBSERVATION_UNKNOWN','RESPONSE_REVIEW_REQUIRED'];
  const o=agent.diagnostics?.responseObservation;
  const labels=[];
  if(o?.artifact==='observed')labels.push('RESPONSE_ARTIFACT_OBSERVED');
  if(agent.reason==='SIGNAL_RESPONSE_BODY_MISSING'||o?.body==='missing')labels.push('RESPONSE_BODY_UNVERIFIED');
  else if((o?.body==='unknown'||!o)&&(['UNKNOWN','MISSING'].includes(agent.state)||o?.signalUnverified||agent.reason==='SIGNAL_RESPONSE_BODY_MISSING'))labels.push('RESPONSE_OBSERVATION_UNKNOWN');
  if(o?.body==='missing'||agent.reason==='SIGNAL_RESPONSE_BODY_MISSING'||
    (o?.signalUnverified&&(o.artifact==='observed'||o.body==='unknown'))||
    ['UNKNOWN','MISSING'].includes(agent.state))labels.push('RESPONSE_REVIEW_REQUIRED');
  return labels;
}
