// Read-only project intelligence. Metadata validation does not assert remote existence.
import {getPath,norm} from './core.js';
import {profileRows} from './profiles.js';
import {isArchived} from './archive.js';

const validRepo = repo => typeof repo==='string' && /^[\w.-]+\/[\w.-]+$/.test(repo) &&
  repo.split('/').every(part=>part!=='.'&&part!=='..');
const present = value => value!==null&&value!==undefined&&value!=='';
function referenceNumber(value,repo,kind){
  if(typeof value==='number')return Number.isSafeInteger(value)&&value>0?value:null;
  if(typeof value!=='string')return null;
  let digits=value;
  if(!/^[1-9]\d*$/.test(value)){
    const match=value.match(/^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/(issues|pull)\/([1-9]\d*)\/?$/i);
    if(!match||match[1].toLowerCase()!==repo.toLowerCase()||match[2]!==kind)return null;
    digits=match[3];
  }
  const n=Number(digits);
  return Number.isSafeInteger(n)&&n>0?n:null;
}
export function metadataLink(repo,kind,values){
  if(!validRepo(repo)||!['issues','pull'].includes(kind))return {state:'invalid',url:null};
  const supplied=values.filter(present);
  if(!supplied.length)return {state:'missing',url:null};
  const numbers=supplied.map(v=>referenceNumber(v,repo,kind));
  if(numbers.some(n=>n===null))return {state:'invalid',url:null};
  const unique=[...new Set(numbers)];
  if(unique.length!==1)return {state:'ambiguous',url:null};
  return {state:'validated',number:unique[0],url:'https://github.com/'+repo+'/'+kind+'/'+unique[0]};
}
export function projectOverview(doc,profile,agents=[]){
  const g=profile.github;
  if(!validRepo(g.repo))throw Error('Invalid project repository');
  const source=profileRows(doc,profile);
  const rows=source.map(row=>({row,id:norm(getPath(row,g.idField))}));
  const counts=new Map();
  for(const {id} of rows)counts.set(id,(counts.get(id)||0)+1);
  const packages=rows.map(({row,id})=>{
    const status=norm(getPath(row,g.statusField))||'UNKNOWN';
    const rawDependencies=getPath(row,g.dependencyField);
    const dependencies=Array.isArray(rawDependencies)?rawDependencies.map(norm):[];
    const validDependencies=rawDependencies==null||Array.isArray(rawDependencies);
    const matched=agents.filter(a=>!isArchived(a)&&a.config?.github?.enabled===true&&
      a.config.github.repo?.toLowerCase()===g.repo.toLowerCase()&&norm(a.config.packageId)===id);
    const identityValid=!!id&&counts.get(id)===1;
    const issue=metadataLink(g.repo,'issues',[getPath(row,profile.issueField||'issue'),...matched.map(a=>a.config.github.issue)]);
    const pr=metadataLink(g.repo,'pull',[getPath(row,'pr')]);
    return {id,status,identityValid,dependencies,validDependencies,
      unresolvedDependencies:dependencies.filter(d=>counts.get(d)!==1),
      monitoredCount:identityValid?matched.length:null,
      issue:identityValid?issue:{state:'ambiguous',url:null},
      pr:identityValid?pr:{state:'ambiguous',url:null}};
  });
  const statuses=Object.create(null);
  for(const row of packages)statuses[row.status]=(statuses[row.status]||0)+1;
  return {total:packages.length,statuses,packages,
    reviewBacklog:packages.filter(p=>p.status==='REVIEW').length,
    withoutMonitoredConversation:packages.filter(p=>p.monitoredCount===0).length,
    ambiguousPackages:packages.filter(p=>!p.identityValid).length};
}
