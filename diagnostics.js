// Observational metadata only; never used to determine continuation eligibility.
export const DEFAULT_DIAGNOSTICS={inactivityMinutes:15,generationMinutes:30};
export function diagnosticSettings(raw={}){
  const read=(value,fallback)=>typeof value==='number'&&Number.isFinite(value)&&value>=0?Math.floor(value):fallback;
  return {inactivityMinutes:read(raw?.inactivityMinutes,DEFAULT_DIAGNOSTICS.inactivityMinutes),generationMinutes:read(raw?.generationMinutes,DEFAULT_DIAGNOSTICS.generationMinutes)};
}
export function tabHealth(tab){
  return !tab?'unavailable':tab.discarded?'discarded':tab.status==='loading'?'loading':'available';
}
export function observeDiagnostic(previous,tab,probe,now=Date.now()){
  const p=previous||{},health=tabHealth(tab);
  if(health!=='available'||!['idle','busy','blocked'].includes(probe?.kind)){
    return {...p,tabHealth:health,lastProbeKind:probe?.kind??null,busySince:null,idleSince:null,observedCount:null};
  }
  const count=Number.isFinite(probe.diagnosticCount)?probe.diagnosticCount:null;
  const continuous=p.tabHealth==='available'&&p.lastProbeKind===probe.kind;
  return {tabHealth:health,lastSuccessfulCheck:now,lastProbeKind:probe.kind,observedCount:count,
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
