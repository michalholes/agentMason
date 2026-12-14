// Explicit, cancellable discovery orchestration. Each step is a separate
// worker request so monitoring can run between requests.
const key=s=>String(s||'').toLowerCase().replace(/[^a-z0-9]/g,'');
const repoKey=r=>key(r.name||r.repo.split('/').at(-1));
export function projectNameHint(tabs,draft){
  if(!draft.project)return '';
  const hints=new Set();
  for(const tab of tabs){
    try{
      const u=new URL(tab.url);
      if(u.origin!=='https://chatgpt.com')continue;
      const segment=u.pathname.split('/')[2]||'';
      if(segment.startsWith(draft.project+'-')&&segment.length>draft.project.length+1)hints.add(segment.slice(draft.project.length+1));
    }catch{}
  }
  return hints.size===1?[...hints][0]:'';
}
export function matchingRepositories(repositories,hint,prefix){
  const h=key(hint),p=key(prefix);
  const names=repositories.filter(r=>h&&repoKey(r)===h);
  const near=repositories.filter(r=>h&&repoKey(r).includes(h));
  const byPrefix=repositories.filter(r=>p&&repoKey(r).startsWith(p));
  return [...new Map([...names,...near,...byPrefix].map(r=>[r.repo.toLowerCase(),r])).values()];
}
const isRateError=e=>/rate limit|HTTP 429|HTTP 401|HTTP 403|network error|permission denied/i.test(String(e.message));
const queueOrder=path=>/(?:^|\/)(?:queue|packages|tasks|work[-_]?packages|work[-_]?items|board)(?:[._-]|\/|$)/i.test(path)?0:/(?:^|\/)(?:coordination|planning|project)(?:\/|$)/i.test(path)?1:2;
export async function searchProfile({draft,ids=[],hint,prefix,request,active=()=>true,progress=()=>{}}){
  const assertActive=()=>{if(!active())throw Error('DISCOVERY_CANCELLED');};
  const get=async m=>{assertActive();const r=await request(m);assertActive();return r;};
  let repositories=[],incomplete=false,selected=[];
  const errors=[],candidates=[];
  if(draft.github.repo){
    const r=await get({action:'repository',repo:draft.github.repo});
    selected=[{...r,branch:draft.github.branch||r.branch}];
    repositories=selected;
  }else{
    let page=1,more=true;
    while(more){
      const r=await get({action:'repositories',query:key(hint)||prefix,page});
      repositories.push(...r.repositories);
      incomplete||=r.incomplete===true;
      more=r.more;page++;
    }
    repositories=[...new Map(repositories.map(r=>[r.repo.toLowerCase(),r])).values()];
    selected=matchingRepositories(repositories,hint,prefix);
    // Name matches only select the search scope, never a validated profile.
    // If no name matches, actual observed IDs can still establish a
    // candidate in repositories with unrelated historical names.
    if(!selected.length&&ids.length)selected=repositories;
  }
  const scanned=[];
  for(const repo of selected){
    scanned.push(repo.repo);
    let paths;
    try{
      if(draft.github.repo&&draft.github.path)paths=[draft.github.path];
      else{
        const r=await get({action:'paths',...repo});
        paths=r.paths;incomplete||=r.incomplete===true;
      }
    }catch(e){
      if(!active()||isRateError(e))throw e;
      incomplete=true;errors.push({repo:repo.repo,message:e.message});continue;
    }
    paths=[...new Set(paths)].sort((a,b)=>queueOrder(a)-queueOrder(b)||a.localeCompare(b));
    for(let i=0;i<paths.length;i++){
      const path=paths[i];
      progress({repo:repo.repo,path,index:i+1,total:paths.length});
      try{
        const schemas=await get({action:'schema',...repo,path,pattern:draft.pattern,ids});
        candidates.push(...schemas.map(schema=>({...repo,path,...schema})));
      }catch(e){
        if(!active()||isRateError(e))throw e;
        incomplete=true;errors.push({repo:repo.repo,path,message:e.message});
      }
    }
  }
  return {repositories,candidates,errors,incomplete,scanned};
}
export function proposedProfile(draft,candidate,choices={}){
  const p=structuredClone(draft);
  if(!p.name)p.name=candidate.name||candidate.repo.split('/').at(-1);
  p.github={...p.github,repo:candidate.repo,branch:candidate.branch,path:candidate.path,
    collection:candidate.collection,idField:candidate.idField,statusField:candidate.statusField,
    dependencyField:choices.dependency??''};
  p.roleField=choices.role??'';p.issueField=choices.issue??'';
  return p;
}

// Only an independently validated sole field or a demonstrated conventional
// role-code mapping is automatic. Remaining optional choices are independent.
export function discoveryMappings(candidate){
  const one=fields=>fields.length===1?fields[0]:'';
  return {dependency:one(candidate.dependencyFields),
    role:one(candidate.roleFields)||(candidate.roleFields.includes(candidate.preferredRoleField)?candidate.preferredRoleField:''),
    issue:one(candidate.issueFields)};
}
