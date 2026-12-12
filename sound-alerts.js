import {attentionReasons} from './attention.js';

export const SOUND_EVENTS=Object.freeze(['github','tab','monitoring']);
export function soundAlertSettings(value={}){
  return Object.fromEntries(SOUND_EVENTS.map(key=>[key,value?.[key]===true]));
}
function eventType(reason){
  if(reason.startsWith('GH_')||['GITHUB_ERROR','RATE_LIMIT','DEPENDENCY_FORMAT','PACKAGE_NOT_UNIQUE','HTTP_ERROR','NETWORK_ERROR','AUTH_ERROR'].includes(reason))return 'github';
  if(reason.startsWith('TAB_')||reason==='MISSING')return 'tab';
  return 'monitoring';
}
export function attentionEventTypes(agent){
  return [...new Set(attentionReasons(agent).map(eventType))];
}
export function shouldSound(previous,next,rawSettings){
  const settings=soundAlertSettings(rawSettings);
  const old=new Set(attentionEventTypes(previous));
  return attentionEventTypes(next).some(type=>settings[type]&&!old.has(type));
}
