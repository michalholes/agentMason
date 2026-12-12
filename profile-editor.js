// The graphical editor uses the same canonical profile validator as JSON editing.
import {profile} from './profiles.js';
export const PROFILE_FIELDS=[
  ['name','profileName','text'],['project','profileProject','text'],
  ['pattern','profilePattern','text'],['roleField','profileRoleField','text'],
  ['issueField','profileIssueField','text'],['defaults.prompt','prompt','textarea'],
  ['defaults.autoContinue','autoContinue','checkbox'],['defaults.interval','interval','number',30],
  ['defaults.delay','delay','number',0],['defaults.maxCycles','maxCycles','number',0],
  ['github.repo','repo','text'],['github.branch','branch','text'],['github.path','path','text'],
  ['github.collection','collection','text'],['github.idField','idField','text'],
  ['github.statusField','statusField','text'],['github.dependencyField','dependencyField','text'],
  ['github.map.ready','readyMap','list'],['github.map.wait','waitMap','list'],
  ['github.map.stop','stopMap','list'],['github.autoResume','autoResume','checkbox']
];
const get=(o,path)=>path.split('.').reduce((x,k)=>x?.[k],o);
export function fieldValues(p){
  return Object.fromEntries(PROFILE_FIELDS.map(([key,,kind])=>{
    const v=get(p,key);
    return [key,kind==='checkbox'?v===true:kind==='list'?(Array.isArray(v)?v.join(', '):''):v??''];
  }));
}
export function editProfileFields(raw,values){
  const next=structuredClone(raw);
  for(const [key,,kind,min] of PROFILE_FIELDS){
    if(!Object.hasOwn(values,key))continue;
    let v=values[key];
    if(kind==='number'){
      if(v===''||!Number.isSafeInteger(Number(v))||Number(v)<min)throw Error('Invalid '+key);
      v=Number(v);
    }else if(kind==='list')v=String(v).split(',').map(s=>s.trim()).filter(Boolean);
    else if(kind==='checkbox')v=v===true;
    else v=String(v);
    const parts=key.split('.'),last=parts.pop();
    const parent=parts.reduce((o,k)=>{
      if(!o[k]||typeof o[k]!=='object'||Array.isArray(o[k]))o[k]={};
      return o[k];
    },next);
    parent[last]=v;
  }
  return next;
}
export function validateProfileFields(raw,values){return profile(editProfileFields(raw,values));}
