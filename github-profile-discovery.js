// Restricted discovery API: every URL is constructed locally and uses the
// existing GET-only GitHub client, including its shared rate-limit state.
import {readProfileDocument} from './github.js';
import {inferQueueSchemas} from './profile-discovery.js';
const origin='https://api.github.com';
const repoName=v=>typeof v==='string'&&/^[\w.-]+\/[\w.-]+$/.test(v)&&!v.split('/').some(s=>s==='.'||s==='..');
const base=repo=>origin+'/repos/'+repo.split('/').map(encodeURIComponent).join('/');
const cleanRepo=r=>repoName(r?.full_name)&&typeof r.default_branch==='string'&&r.default_branch?{repo:r.full_name,branch:r.default_branch,name:r.name||r.full_name.split('/')[1]}:null;
const validPath=p=>typeof p==='string'&&p.toLowerCase().endsWith('.json')&&!p.split('/').some(s=>!s||s==='.'||s==='..');
export async function discoveryRequest(m,get,{hasToken=false}={}){
  if(m.action==='repositories'){
    const page=Number(m.page??1);
    if(!Number.isSafeInteger(page)||page<1)throw Error('Invalid page');
    if(hasToken){
      const data=await get(origin+'/user/repos?per_page=100&sort=full_name&page='+page);
      if(!Array.isArray(data))throw Error('Invalid repository list');
      return {repositories:data.map(cleanRepo).filter(Boolean),more:data.length===100};
    }
    const query=String(m.query||'').trim();
    if(!query||!/^[a-zA-Z0-9._ -]+$/.test(query))throw Error('Enter repository name or project name');
    const data=await get(origin+'/search/repositories?q='+encodeURIComponent(query+' in:name')+'&per_page=100&page='+page);
    if(!Array.isArray(data?.items))throw Error('Invalid repository search');
    return {repositories:data.items.map(cleanRepo).filter(Boolean),more:page*100<Math.min(data.total_count??0,1000),incomplete:data.incomplete_results===true||(data.total_count??0)>1000};
  }
  if(!repoName(m.repo))throw Error('Repository must be owner/repo');
  if(m.action==='repository'){
    const result=cleanRepo(await get(base(m.repo)));
    if(!result)throw Error('Invalid repository metadata');
    return result;
  }
  if(typeof m.branch!=='string'||!m.branch)throw Error('Branch required');
  if(m.action==='paths'){
    // Resolve the branch to a tree SHA (branch names may contain slashes).
    const b=await get(base(m.repo)+'/branches/'+encodeURIComponent(m.branch));
    const tree=b?.commit?.commit?.tree?.sha;
    if(typeof tree!=='string'||! /^[a-f0-9]{40,64}$/i.test(tree))throw Error('Invalid branch tree');
    const data=await get(base(m.repo)+'/git/trees/'+tree+'?recursive=1');
    if(!Array.isArray(data?.tree))throw Error('Invalid repository tree');
    return {paths:data.tree.filter(e=>e.type==='blob'&&validPath(e.path)).map(e=>e.path),incomplete:data.truncated===true};
  }
  if(m.action==='schema'){
    if(!validPath(m.path))throw Error('JSON path required');
    const p={github:{repo:m.repo,branch:m.branch,path:m.path}};
    const doc=await readProfileDocument(p,get);
    return inferQueueSchemas(doc,{pattern:m.pattern,ids:Array.isArray(m.ids)?m.ids:[]});
  }
  throw Error('Unknown discovery operation');
}
