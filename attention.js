import {isGithubStopped} from './core.js';
// Actionable attention is presentation only, not continuation eligibility.
const normalPause=new Set(['USER','SEND_CONFIRMED_BY_USER','']);
export function attentionReasons(agent){
  if(!agent||agent.archivedAt!=null)return [];
  const reasons=new Set();
  const gh=agent.githubState;
  if(gh?.status==='BLOCKED')reasons.add('GH_BLOCKED');
  if(agent.mode==='paused'&&!normalPause.has(agent.reason||''))reasons.add(agent.reason);
  if(agent.config?.github?.enabled&&gh?.kind==='unknown'&&(agent.mode==='running'||isGithubStopped(agent)))reasons.add(gh.reason||'GH_UNKNOWN');
  if(agent.mode==='running'){
    if(['MISSING','UNKNOWN'].includes(agent.state)&&agent.diagnostics?.tabHealth!=='loading')reasons.add(agent.reason||agent.state);

    if(agent.reason==='GH_UNKNOWN')reasons.add('GH_UNKNOWN');
    if(['unavailable','discarded'].includes(agent.diagnostics?.tabHealth))reasons.add(agent.diagnostics.tabHealth==='discarded'?'TAB_DISCARDED':'TAB_UNAVAILABLE');
  }
  return [...reasons];
}
export function attentionCount(agents=[]){return agents.filter(a=>attentionReasons(a).length>0).length;}
export async function updateAttentionBadge(action,agents=[]){
  const count=attentionCount(agents);
  if(!action?.setBadgeText)return count;
  await action.setBadgeText({text:count?String(count):''});
  if(count&&action.setBadgeBackgroundColor)await action.setBadgeBackgroundColor({color:'#B64149'});
  return count;
}
