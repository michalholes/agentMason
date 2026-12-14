import {chatKey} from './core.js';
import {PROFILE_TEMPLATE,projectId} from './profiles.js';

export function normalizePrefix(raw){
  const prefix=String(raw??'').trim().toUpperCase();
  if(!/^[A-Z][A-Z0-9]*$/.test(prefix))throw Error('Use a prefix containing letters and digits, starting with a letter');
  return prefix;
}
export function patternForPrefix(raw){return '\\b'+normalizePrefix(raw)+'-\\d+\\b';}
export function prefixFromPattern(pattern){
  // Recognize only simple forms; never reinterpret an advanced regex.
  const m=String(pattern??'').match(/^\\b([A-Za-z][A-Za-z0-9]*)-\\d(?:\+|\{[0-9]+\})\\b$/);
  return m?normalizePrefix(m[1]):'';
}
export function unknownPrefixSuggestions(tabs,profiles,dismissed=[]){
  const hidden=new Set(dismissed), found=new Map();
  const known=new Set(profiles.map(p=>prefixFromPattern(p.pattern)).filter(Boolean));
  for(const tab of tabs){
    const key=chatKey(tab.url);
    if(!key)continue;
    const title=String(tab.title||'');
    const ids=[...new Set((title.match(/\b[A-Za-z][A-Za-z0-9]*-\d+\b/g)||[]).map(s=>s.toUpperCase()))];
    if(ids.length!==1)continue;
    const id=ids[0],prefix=id.split('-')[0];
    if(known.has(prefix)||hidden.has(prefix))continue;
    if(profiles.some(p=>{if(p.kind==='general')return false;try{return new RegExp(p.pattern,'i').test(title);}catch{return false;}}))continue;
    const item=found.get(prefix)||{prefix,conversations:new Set(),projects:new Set()};
    item.conversations.add(key);item.projects.add(projectId(tab.url));found.set(prefix,item);
  }
  return [...found.values()].map(({prefix,conversations,projects})=>({prefix,count:conversations.size,project:projects.size===1?[...projects][0]:''})).sort((a,b)=>a.prefix.localeCompare(b.prefix));
}
export function suggestedProfile(suggestion){
  const p=structuredClone(PROFILE_TEMPLATE);
  p.name='';p.pattern=patternForPrefix(suggestion.prefix);p.project=suggestion.project||'';
  p.autoRegister=false;p.autoStart=false;p.github.repo='';p.github.branch='';p.github.path='';
  return p;
}

// Manual setup uses the same local evidence as the suggestion path. Dismissal
// hides a suggestion, but does not erase the context of an explicit New action.
export function newProfileDraft(tabs,profiles){
  const suggestions=unknownPrefixSuggestions(tabs,profiles);
  if(suggestions.length===1)return suggestedProfile(suggestions[0]);
  const p=structuredClone(PROFILE_TEMPLATE);
  p.pattern='';p.github.repo='';p.github.branch='';p.github.path='';
  return p;
}

export function observedPackageIds(tabs,draft){
  const ids=new Set();
  if(!draft.pattern)return [];
  let regex;
  try{regex=new RegExp(draft.pattern,'gi');}catch{return [];}
  for(const tab of tabs){
    if(!chatKey(tab.url)||(draft.project&&projectId(tab.url)!==draft.project))continue;
    const matches=[...new Set((String(tab.title||'').match(regex)||[]).map(id=>id.toUpperCase()))];
    if(matches.length===1)ids.add(matches[0]);
  }
  return [...ids].sort();
}
