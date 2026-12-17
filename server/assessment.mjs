// Informational evidence only. This module has no execution or browser submission API.
export function assessWaiting(record,{duplicate=false,monitoringEnabled=false,profileEnabled=false,githubFresh=false,identityVerified=false}={}){
  const reasons=[];
  if(duplicate)reasons.push('duplicate report');
  if(record?.report?.status!=='Waiting for Continue')reasons.push('not waiting');
  if(!monitoringEnabled||!profileEnabled)reasons.push('monitoring disabled');
  if(!githubFresh||record?.githubAvailability!=='matched')reasons.push('GitHub status unavailable or stale');
  if(!['ACTIVE','PARTIAL'].includes(record?.githubStatus))reasons.push('package not active');
  if(!identityVerified)reasons.push('conversation identity unverified');
  return {assessment:reasons.length?'not-candidate':'candidate-for-existing-protocol-check',reasons,execution:'not-run'};
}

// A supervisor must verify the selected conversation; a search title alone is insufficient.
export function assessSearch(matches,expectedId){
  if(!Array.isArray(matches))return {status:'unavailable'};
  if(matches.length!==1)return {status:matches.length?'ambiguous':'not-found'};
  const item=matches[0];
  if(typeof expectedId!=='string'||!expectedId||item?.stableId!==expectedId||item.supervisorVerified!==true)
    return {status:'unverified'};
  return {status:'verified',stableId:expectedId};
}

export const unavailableBrowser={
  async check(){return {status:'unavailable',reason:'No supported supervised browser session connected'};},
  async open(){return {status:'unavailable',reason:'No supported supervised browser session connected'};},
  async discover(){return {status:'unavailable',reason:'No supported supervised browser session connected'};},
  async submit(){return {status:'unavailable',reason:'No supported supervised browser session connected'};}
};
