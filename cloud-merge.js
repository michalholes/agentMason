// Three-way merge for configuration data. No I/O; no automatic conflict winner.
import {validateConfiguration} from './portability.js';
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export function mergeConfiguration(baseRaw,localRaw,remoteRaw,choices={}){
  const base=validateConfiguration(baseRaw),local=validateConfiguration(localRaw),remote=validateConfiguration(remoteRaw);
  const conflicts=[];
  function choose(key,b,l,r){
    if(eq(l,r))return l;
    if(eq(l,b))return r;
    if(eq(r,b))return l;
    const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
    if([b,l,r].every(object)){
      const keys=new Set([b,l,r].flatMap(x=>Object.keys(x)));
      return Object.fromEntries([...keys].map(k=>[k,choose(key+'.'+k,b[k],l[k],r[k])]).filter(([,v])=>v!==undefined));
    }
    if(Object.hasOwn(choices,key)&&['local','remote'].includes(choices[key]))return choices[key]==='local'?l:r;
    conflicts.push({key,base:b??null,local:l??null,remote:r??null});
    return l;
  }
  const maps=[base,local,remote].map(c=>new Map(c.profiles.map(p=>[p.id,p])));
  const ids=new Set(maps.flatMap(m=>[...m.keys()]));
  const profiles=[];
  for(const id of ids){
    const p=choose('profile:'+id,...maps.map(m=>m.get(id)));
    if(p!==undefined)profiles.push(p);
  }
  const preferences={};
  for(const key of ['language','theme'])preferences[key]=choose('preference:'+key,base.preferences[key],local.preferences[key],remote.preferences[key]);
  return {configuration:conflicts.length?null:validateConfiguration({...local,profiles,preferences}),conflicts};
}
