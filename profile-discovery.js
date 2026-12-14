// Evidence-only schema discovery. No repository data is retained or applied here.
import {getPath,norm} from './core.js';
import {profileRows} from './profiles.js';

const record=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const fieldKey=k=>k&&!k.includes('.')&&!['__proto__','constructor','prototype'].includes(k);
const canonical=k=>k.split('.').at(-1).replace(/[^a-z0-9]/gi,'').toLowerCase();
const aliases={
  id:['id','packageid','workpackageid','taskid','key','code'],
  status:['status','state','phase'],
  dependency:['dependencies','deps','dependson','requires','prerequisites'],
  role:['role','rolename','agentrole','agent','assignee'],
  issue:['issue','issuenumber','githubissue','githubissuenumber','ticket']
};
function paths(row,prefix=''){
  return Object.entries(row).flatMap(([k,v])=>{
    if(!fieldKey(k))return [];
    const key=prefix?prefix+'.'+k:k;
    return record(v)?paths(v,key):[key];
  });
}
function collections(doc,path=''){
  if(Array.isArray(doc))return doc.length&&doc.every(record)?[{path,rows:doc,keyed:false}]:[];
  if(!record(doc))return [];
  const entries=Object.entries(doc);
  const own=entries.length&&entries.every(([,v])=>record(v))?[{path,rows:entries.map(([,v])=>v),keys:entries.map(([k])=>k),keyed:true}]:[];
  return [...own,...entries.flatMap(([k,v])=>fieldKey(k)?collections(v,path?path+'.'+k:k):[])];
}
const allUnique=values=>values.length===new Set(values).size;
const stringValue=v=>typeof v==='string'&&v.trim()!=='';
const issueValue=v=>Number.isSafeInteger(Number(v))&&Number(v)>0&&/^[1-9]\d*$/.test(String(v));
const depValue=v=>Array.isArray(v)&&v.every(stringValue);
const rank=(fields,kind)=>fields.filter(f=>aliases[kind].includes(canonical(f)));
function optionalFields(rows,fields,kind,valid){
  return rank(fields,kind).filter(f=>{
    const values=rows.map(r=>getPath(r,f)).filter(v=>v!=null);
    return values.length>0&&values.every(valid);
  });
}
export function inferQueueSchemas(doc,{pattern,ids=[]}){
  let rx;
  try{rx=new RegExp('^(?:'+pattern+')$','i');}catch{return [];}
  if(!pattern)return [];
  const expected=new Set(ids.map(norm));
  const results=[];
  for(const c of collections(doc)){
    const fields=[...new Set(c.rows.flatMap(r=>paths(r)))];
    const idFields=fields.filter(f=>{
      const values=c.rows.map(r=>getPath(r,f));
      return values.every(stringValue)&&allUnique(values.map(norm))&&values.some(v=>rx.test(v));
    });
    // The existing runtime supports keyed collections via a synthetic top-level ID.
    if(c.keyed&&c.keys.every(stringValue)&&allUnique(c.keys.map(norm))&&c.keys.some(v=>rx.test(v))&&!c.rows.some(r=>Object.hasOwn(r,'id')))idFields.push('id');
    for(const idField of idFields){
      const rows=profileRows(doc,{github:{collection:c.path,idField}});
      const values=rows.map(r=>getPath(r,idField));
      if(!values.every(stringValue)||!allUnique(values.map(norm)))continue;
      const matching=values.filter(v=>rx.test(v));
      const matched=matching.filter(v=>expected.has(norm(v)));
      if(expected.size&&!matched.length)continue;
      // The current monitoring evaluator compares IDs exactly; don't assert
      // compatibility for lowercase/mixed-case queue IDs normalized by titles.
      if(matching.some(v=>v!==norm(v)))continue;
      const statusFields=rank(fields,'status').filter(f=>f!==idField&&rows.every(r=>stringValue(getPath(r,f))));
      // Support alternative nonstandard state fields when their values match
      // actual known state vocabulary; arbitrary string columns are not states.
      for(const f of fields){
        if(statusFields.includes(f)||f===idField)continue;
        if(rows.every(r=>stringValue(getPath(r,f))&&['READY','ACTIVE','WAITING','PARTIAL','BLOCKED','REVIEW','VERIFIED','INTEGRATED','DONE','CANCELLED'].includes(norm(getPath(r,f)))))statusFields.push(f);
      }
      for(const statusField of statusFields){
        const dependencyFields=optionalFields(rows,fields,'dependency',depValue);
        const roleFields=optionalFields(rows,fields,'role',stringValue);
        const issueFields=optionalFields(rows,fields,'issue',issueValue);
        // A conventional role code and its descriptive role_name are not
        // competing role identifiers when every row demonstrates that pair.
        const preferredRoles=roleFields.filter(f=>f.split('.').at(-1)==='role'&&
          roleFields.includes(f+'_name')&&rows.every(r=>{
            const code=getPath(r,f),name=getPath(r,f+'_name');
            return typeof code==='string'&&/^A\d+$/i.test(code)&&stringValue(name)&&
              /[a-z]/i.test(name)&&norm(name)!==norm(code)&&!/^A\d+$/i.test(name);
          }));
        const preferredRoleField=roleFields.length===2&&preferredRoles.length===1?preferredRoles[0]:null;
        results.push({collection:c.path,idField,statusField,dependencyFields,roleFields,issueFields,
          ...(preferredRoleField?{preferredRoleField}:{}),
          matchedIds:expected.size?matched:matching,observedMatches:matched.length,
          statuses:[...new Set(rows.map(r=>norm(getPath(r,statusField))))].sort(),rowCount:rows.length});
      }
    }
  }
  return results;
}
