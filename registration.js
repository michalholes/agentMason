// Discovery only. Existing signal, GitHub and dispatch checks remain in the worker.
import {chatKey,newAgent,transition} from './core.js';
import {projectId,packageFromTitle,packageKey,discover} from './profiles.js';
import {readProfileDocument,checkGithub} from './github.js';

// A specific project is mandatory for unattended registration. Never select one of
// several distinct chats for the same package, or one of several matching profiles.
export function registrationCandidates(tabs,agents,profiles,excluded=[]){
  const known=new Set([...agents.map(a=>a.key),...excluded]);
  const occupied=new Set(agents.map(a=>packageKey(a.config)).filter(Boolean));
  const active=profiles.filter(p=>p.autoRegister===true&&p.project);
  const byConversation=new Map();
  for(const t of tabs){
    const key=chatKey(t.url);if(!key||known.has(key))continue;
    const matches=active.flatMap(p=>{
      if(projectId(t.url)!==p.project)return [];
      try{const id=packageFromTitle(t.title,p);return id?[{profile:p,packageId:id}]:[];}catch{return [];}
    });
    if(!matches.length)continue;
    const list=byConversation.get(key)||[];
    list.push(...matches.map(m=>({...m,key,tab:t,packageKey:`${m.profile.github.repo.toLowerCase()}:${m.packageId}`})));
    byConversation.set(key,list);
  }
  const potential=[];
  for(const list of byConversation.values()){
    const identities=new Set(list.map(c=>JSON.stringify([c.profile.id,c.packageKey])));
    const available=list.find(c=>!c.tab.discarded&&c.tab.status!=='loading');
    if(identities.size===1&&available&&!occupied.has(available.packageKey))potential.push(available);
  }
  // Count every distinct conversation matching a package, including ambiguous
  // profile matches, so no second chat is silently preferred over it.
  const owners=new Map();
  for(const [key,list] of byConversation){for(const c of list){if(!owners.has(c.packageKey))owners.set(c.packageKey,new Set());owners.get(c.packageKey).add(key);}}
  return potential.filter(c=>owners.get(c.packageKey).size===1);
}

// Read-only view of the last discovery scan. Reconcile against current tabs,
// profiles and tracked/excluded conversations; never use these rows to start work.
export function visiblePendingDiscovery(s,tabs){
  const current=new Map(registrationCandidates(tabs,s.agents,s.profiles,s.registrationExcluded||[]).map(c=>[c.key,c]));
  return (s.pendingDiscovery||[]).flatMap(r=>{
    const c=current.get(r.key);
    if(!c||c.profile.id!==r.profileId||c.packageId!==r.packageId)return [];
    return [{...r,title:c.tab.title||c.packageId,profileName:c.profile.name}];
  });
}

export async function registerNewAgents(s,tabs,get,{readTabs,log,now=Date.now()}={}){
  s.pendingDiscovery=[];
  s.pendingDiscoveryCheckedAt=now;
  const candidates=registrationCandidates(tabs,s.agents,s.profiles,s.registrationExcluded||[]);
  if(!candidates.length)return 0;
  const groups=new Map();
  for(const c of candidates){if(!groups.has(c.profile.id))groups.set(c.profile.id,[]);groups.get(c.profile.id).push(c);}
  const batches=await Promise.all([...groups.values()].map(async group=>{
    const p=group[0].profile;
    try{
      const doc=await readProfileDocument(p,get);
      const results=discover(group.map(c=>c.tab),s.agents,p,doc);
      const eligible=results.filter(r=>!r.reason&&(!p.autoStart||p.github.map.ready.includes(r.status)));
      const checked=await Promise.all(eligible.map(async r=>{
        const c=group.find(c=>c.key===r.key);
        const gh=await checkGithub({config:r.config},get);
        return {c,r,gh};
      }));
      // Observe the existing eligibility decisions; do not make extra requests.
      const diagnostics=results.flatMap(r=>{
        const c=group.find(c=>c.key===r.key);
        if(!c)return [];
        let status=r.status,reason=r.reason;
        if(!reason&&p.autoStart&&!p.github.map.ready.includes(r.status))reason='AWAITING_READY_STATUS';
        if(!reason){
          const gh=checked.find(x=>x.r.key===r.key)?.gh;
          if(!gh||!['ready','wait'].includes(gh.kind)||(p.autoStart&&gh.kind!=='ready')){
            status=gh?.status||status;
            reason=gh?.reason||'GITHUB_CHECK_FAILED';
          }
        }
        return reason?[{key:c.key,profileId:p.id,packageId:c.packageId,status,reason}]:[];
      });
      return {p,checked,diagnostics,error:checked.some(x=>x.gh?.kind==='unknown')?'GITHUB_CHECK_FAILED':null};
    }catch{return {p,checked:[],diagnostics:group.map(c=>({key:c.key,profileId:p.id,packageId:c.packageId,status:'',reason:'PROFILE_READ_FAILED'})),error:'PROFILE_READ_FAILED'};}
  }));
  s.registrationErrors ||= {};
  for(const {p,error} of batches){
    if(error){if(s.registrationErrors[p.id]!==error)log(s,null,`AUTO_DISCOVERY_ERROR: ${p.name} · ${error}`);s.registrationErrors[p.id]=error;}
    else if(s.registrationErrors[p.id]){delete s.registrationErrors[p.id];log(s,null,`AUTO_DISCOVERY_RECOVERED: ${p.name}`);}
  }
  // Re-read tabs after network I/O; a tab can have navigated or acquired a duplicate.
  const latest=registrationCandidates(await readTabs(),s.agents,s.profiles,s.registrationExcluded||[]);
  const byKey=new Map(latest.map(c=>[c.key,c]));let count=0;
  for(const {p,checked} of batches)for(const {c,r,gh} of checked){
    const current=byKey.get(c.key);
    if(!current||current.profile.id!==p.id||current.packageId!==c.packageId)continue;
    if(!gh||!['ready','wait'].includes(gh.kind))continue;
    if(p.autoStart&&gh.kind!=='ready')continue;
    if(s.agents.some(a=>a.key===r.key||packageKey(a.config)===packageKey(r.config)))continue;
    let a=newAgent(current.tab.url,current.tab.id,r.config,now);
    if(p.autoStart)a=transition(a,'start',now);
    a.githubState=gh;s.agents.push(a);count++;
    log(s,a,p.autoStart?'AUTO_REGISTERED_STARTED':'AUTO_REGISTERED');
  }
  s.pendingDiscovery=batches.flatMap(b=>b.diagnostics).filter(r=>{
    const current=byKey.get(r.key);
    return current&&current.profile.id===r.profileId&&current.packageId===r.packageId&&!s.agents.some(a=>a.key===r.key);
  });
  return count;
}
