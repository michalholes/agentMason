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
    if(profiles.some(p=>{try{return new RegExp(p.pattern,'i').test(title);}catch{return false;}}))continue;
    const item=found.get(prefix)||{prefix,conversations:new Set(),projects:new Set()};
    item.conversations.add(key);item.projects.add(projectId(tab.url));found.set(prefix,item);
  }
  return [...found.values()].map(({prefix,conversations,projects})=>({prefix,count:conversations.size,project:projects.size===1?[...projects][0]:''})).sort((a,b)=>a.prefix.localeCompare(b.prefix));
}
export function suggestedProfile(suggestion){
  const p=structuredClone(PROFILE_TEMPLATE);
  p.name='';p.pattern=patternForPrefix(suggestion.prefix);p.project=suggestion.project||'';
  p.autoRegister=false;p.autoStart=false;p.github.repo='';p.github.path='';
  return p;
}
