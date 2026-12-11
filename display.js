// Presentation only: use Chrome's title for the exact tracked conversation.
import {chatKey} from './core.js';
import {projectId} from './profiles.js';
export const TITLE_CACHE_KEY='watchdogDisplayTitles';
const clean=x=>typeof x==='string'?x.trim():'';
const usefulTitle=x=>{const t=clean(x);return t&&!/^(chatgpt|new chat|nový čet|nový chat|loading…?)$/i.test(t)?t:'';};
export function conversationTab(agent,tabs=[]){
  const matches=tabs.filter(t=>chatKey(t.url)===agent.key);
  return matches.find(t=>t.id===agent.tabId)||matches[0]||null;
}
export function displayProject(agent,profiles=[],tab=null){
  const id=projectId(tab?.url||agent.url);
  const exact=profiles.filter(p=>id&&p.project===id);
  if(exact.length===1)return clean(exact[0].name);
  const repo=clean(agent.config?.github?.repo).toLowerCase();
  const same=profiles.filter(p=>repo&&clean(p.github?.repo).toLowerCase()===repo);
  if(same.length===1)return clean(same[0].name);
  return '';
}
export function updateTitleCache(agents=[],tabs=[],previous={}){
  const next=Object.create(null);
  for(const a of agents){
    const title=usefulTitle(conversationTab(a,tabs)?.title)||usefulTitle(previous?.[a.key]);
    if(title)next[a.key]=title;
  }
  return next;
}
export function agentDisplay(agent,tabs=[],profiles=[],cache={}){
  const tab=conversationTab(agent,tabs), c=agent.config||{};
  const name=usefulTitle(tab?.title)||usefulTitle(cache?.[agent.key]);
  const packageId=clean(c.packageId), role=clean(c.name), project=displayProject(agent,profiles,tab);
  return {title:name||packageId||role||'—',details:[...new Set([packageId,role,project].filter(Boolean))].join(' · ')};
}
