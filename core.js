export const DEFAULT_DELAY_SECONDS = 0;
export const DEFAULT_MAP = {ready:['ACTIVE','READY'],wait:['WAITING'],stop:['BLOCKED','REVIEW','INTEGRATED','DONE']};
export const norm = x => String(x ?? '').trim().toUpperCase();
export function chatKey(raw) {
  try {const u=new URL(raw); if(u.origin!=='https://chatgpt.com') return null;
    const m=u.pathname.match(/(?:^|\/)c\/([a-zA-Z0-9-]+)\/?$/); return m ? `https://chatgpt.com/c/${m[1]}` : null;
  } catch {return null;}
}
export function config(input={}) {
  const number=(x,d,min)=>{const n=Number(x);return x===''||x==null||!Number.isFinite(n)?d:Math.max(min,Math.floor(n));};
  const g=input.github||{};
  const list=(x,d)=>Array.isArray(x)?[...new Set(x.map(norm).filter(Boolean))]:d.slice();
  const map={ready:list(g.map?.ready,DEFAULT_MAP.ready),wait:list(g.map?.wait,DEFAULT_MAP.wait),stop:list(g.map?.stop,DEFAULT_MAP.stop)};
  if(new Set([...map.ready,...map.wait,...map.stop]).size!==map.ready.length+map.wait.length+map.stop.length) throw Error('Overlapping status mapping');
  const repo=String(g.repo||'').trim();
  if(repo&&!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw Error('Repository must be owner/repo');
  const path=String(g.path||'').trim();
  if(path&&path.split('/').some(s=>!s||s==='.'||s==='..')) throw Error('Invalid repository path');
  const issue=String(g.issue||'').trim(); if(issue&&!/^[1-9]\d*$/.test(issue)) throw Error('Invalid issue number');
  if(g.enabled&&path&&!String(input.packageId||'').trim()) throw Error('Package ID required for JSON tracking');
  if(g.enabled&&(!repo||(!path&&!issue))) throw Error('GitHub requires repository and JSON path or issue');
  return {name:String(input.name||'Agent').trim()||'Agent',packageId:String(input.packageId||'').trim(),prompt:String(input.prompt||'Pokračuj'),autoContinue:input.autoContinue===true,interval:number(input.interval,30,30),delay:number(input.delay,DEFAULT_DELAY_SECONDS,0),maxCycles:number(input.maxCycles,0,0),github:{enabled:!!g.enabled,repo,branch:String(g.branch||'').trim(),issue,path,collection:String(g.collection||'').trim(),idField:String(g.idField||'id').trim(),statusField:String(g.statusField||'status').trim(),dependencyField:String(g.dependencyField||'dependencies').trim(),map,autoResume:!!g.autoResume}};
}
// Local storage upgrade only. A stored 10-second delay has no provenance:
 // migrate all such values once, including archived agents. The marker is
 // saved atomically with the changed records, never in portable backups.
export function migrateDefaultDelay(state){
  if(state.defaultDelayMigrated===true)return state;
  const migrate=(record,field)=>record?.[field]?.delay===10
    ?{...record,[field]:{...record[field],delay:DEFAULT_DELAY_SECONDS}}:record;
  return {...state,agents:state.agents.map(a=>migrate(a,'config')),
    profiles:state.profiles.map(p=>migrate(p,'defaults')),defaultDelayMigrated:true};
}
export function newAgent(url,tabId,cfg,now=Date.now()) {const key=chatKey(url);if(!key)throw Error('Open an existing ChatGPT conversation first');return {id:crypto.randomUUID(),key,url,tabId,config:config(cfg),mode:'stopped',state:'STOPPED',reason:'',cycles:0,lastActivity:now,lastSent:null,lastCheck:0,readySince:null,observedBusy:false,baseline:null,pending:false,githubState:null,consumedSignals:[],readySignal:null,dispatch:null};}
export function transition(a,action,now=Date.now()) {
  const b={...a,lastActivity:now};
  if(action==='start'||action==='resume') {if(action==='start'){b.cycles=0;b.lastSent=null;} b.mode='running';b.state='CHECKING';b.reason='';b.lastCheck=0;b.readySince=null;b.pending=false;b.observedBusy=false;b.baseline=null;b.readySignal=null;}
  else if(action==='pause'||action==='stop'){b.mode=action==='pause'?'paused':'stopped';b.state=action==='pause'?'PAUSED':'STOPPED';b.reason='USER';b.pending=false;b.readySince=null;}
  else if(action==='acknowledgeSent'){
    if(b.mode!=='paused'||!['SEND_UNCERTAIN','SEND_UNCERTAIN_RESTART'].includes(b.reason)||b.dispatch||b.pending)throw Error('No uncertain send to acknowledge');
    // Explicit human confirmation; no submission or automatic resume here.
    b.cycles++;b.lastSent=now;b.lastSentSource='user_confirmation';b.reason='SEND_CONFIRMED_BY_USER';b.readySince=null;b.readySignal=null;b.observedBusy=false;b.baseline=null;
    if(b.config.maxCycles&&b.cycles>=b.config.maxCycles){b.mode='stopped';b.state='STOPPED';b.reason='MAX_CYCLES';}
  }
  else if(action==='prepare'){if(b.mode!=='running'||b.state!=='READY'||b.pending||b.config.autoContinue)throw Error('Not ready');b.pending=true;b.state='REVIEW';b.reason='USER_REVIEW';}
  else if(action==='sent'){if(!b.pending||b.mode!=='running')throw Error('No pending review');b.pending=false;b.cycles++;b.lastSent=now;b.state='AWAITING_GENERATION';b.reason='';b.readySince=null;b.observedBusy=false;b.baseline=null;if(b.config.maxCycles&&b.cycles>=b.config.maxCycles){b.mode='stopped';b.state='STOPPED';b.reason='MAX_CYCLES';}}
  else if(action==='cancel'){if(!b.pending)throw Error('No pending review');b.pending=false;b.mode='paused';b.state='PAUSED';b.reason='USER';b.readySince=null;}
  else throw Error('Unknown action');return b;
}
// Only a GitHub-originated stop can be reopened automatically. Explicit user
// stops, pauses, uncertain sends and exhausted cycle limits remain untouched.
export function isGithubStopped(a){
  return a.archivedAt==null&&a.mode==='stopped'&&a.state==='STOPPED'&&['GH_STOP','ISSUE_CLOSED'].includes(a.reason)&&a.config.github.enabled&&!a.pending&&!a.dispatch&&!(a.config.maxCycles&&a.cycles>=a.config.maxCycles);
}
export function canReopen(a,gh){
  return isGithubStopped(a)&&gh?.kind==='ready'&&gh.reason==='GH_READY'&&a.config.github.map.ready.includes(gh.status);
}
function knownSignalSnapshot(probe){
  return probe?.kind==='idle'&&(!!probe.signalId||['SIGNAL_MISSING','SIGNAL_LAST_TURN_USER'].includes(probe.signalReason));
}
export function reopenAgent(a,gh,now=Date.now()){
  if(!canReopen(a,gh))return a;
  const excluded=[...new Set([...(a.preReopenSignals||[]),...(a.stopSignalId?[a.stopSignalId]:[])])];
  return {...transition(a,'resume',now),githubState:gh,preReopenSignals:excluded,
    reopenNeedsBaseline:!!a.config.autoContinue&&(!a.stopSignalKnown||!!a.reopenNeedsBaseline),stopSignalId:null,stopSignalKnown:false};
}
export function getPath(o,path){return path?path.split('.').reduce((v,k)=>v!=null&&Object.hasOwn(v,k)?v[k]:undefined,o):o;}
export function evaluateGithub(g,pkg,doc,issue){
  const result=(kind,status,reason)=>({kind,status,reason});
  if(issue?.state==='closed')return result('stop','CLOSED','ISSUE_CLOSED');
  let status='',deps=[];const classify=s=>g.map.stop.includes(s)?'stop':g.map.wait.includes(s)?'wait':g.map.ready.includes(s)?'ready':'unknown';
  if(g.path){const collection=getPath(doc,g.collection);const rows=Array.isArray(collection)?collection:collection&&typeof collection==='object'?Object.entries(collection).map(([k,v])=>v&&typeof v==='object'?{...v,[g.idField]:v[g.idField]??k}:null):[];
    const matches=rows.filter(r=>r&&String(getPath(r,g.idField))===pkg);if(matches.length!==1)return result('unknown','','PACKAGE_NOT_UNIQUE');const row=matches[0];status=norm(getPath(row,g.statusField));
    // The coordinator's explicit mapped state is authoritative. Dependency inference
    // is only needed for a waiting package, never to override a ready or stopped one.
    const kind=classify(status);
    if(kind==='stop')return result('stop',status,'GH_STOP');
    if(kind==='ready')return result('ready',status,'GH_READY');
    if(kind==='unknown')return result('unknown',status,'GH_UNKNOWN');
    const raw=getPath(row,g.dependencyField);
    if(raw!=null&&!Array.isArray(raw))return result('unknown',status,'DEPENDENCY_FORMAT');
    deps=raw||[];
    if(deps.length){const done=deps.every(d=>{const hit=rows.filter(r=>r&&String(getPath(r,g.idField))===String(d));return hit.length===1&&['DONE','INTEGRATED'].includes(norm(getPath(hit[0],g.statusField)));});if(!done)return result('wait',status,'DEPENDENCIES');if(classify(status)==='wait'&&g.autoResume)return result('ready',status,'DEPENDENCIES_READY');}
  } else {const labels=(issue?.labels||[]).map(l=>norm(typeof l==='string'?l:l.name));const found=labels.filter(l=>classify(l)!=='unknown');if(found.some(l=>classify(l)==='stop'))status=found.find(l=>classify(l)==='stop');else if(found.some(l=>classify(l)==='wait'))status=found.find(l=>classify(l)==='wait');else status=found.find(l=>classify(l)==='ready')||'';}
  const kind=classify(status);return result(kind,status,kind==='ready'?'GH_READY':kind==='wait'?'GH_WAIT':kind==='stop'?'GH_STOP':'GH_UNKNOWN');
}
// Recover only the extension-local temporary draft pause, never a user pause,
 // an alert, an uncertain send or an outstanding reservation. The next ordinary
 // check still has to establish all continuation conditions from scratch.
export function recoverDraftPause(a,probe,now=Date.now()){
  if(a.archivedAt!=null||a.mode!=='paused'||a.state!=='PAUSED'||a.reason!=='DRAFT_PRESENT'||a.pending||a.dispatch)return a;
  if(probe?.kind==='blocked'&&probe.reason==='UI_ALERT')return {...a,reason:'UI_ALERT',lastActivity:now};
  if(probe?.kind!=='idle'||probe.draftAbsent!==true)return a;
  if(a.config.maxCycles&&a.cycles>=a.config.maxCycles)return {...a,mode:'stopped',state:'STOPPED',reason:'MAX_CYCLES',readySince:null,readySignal:null,lastActivity:now};
  return {...a,mode:'running',state:'CHECKING',reason:'DRAFT_RECOVERED',lastCheck:0,readySince:null,readySignal:null,lastActivity:now};
}
export function advance(a,probe,gh,now=Date.now()) {
  let b={...a,lastCheck:now,githubState:gh??null};if(b.mode!=='running')return b;
  function set(state,reason=''){if(b.state!==state||b.reason!==reason)b.lastActivity=now;b.state=state;b.reason=reason;return b;}
  if(gh&&gh.kind==='stop'){b.mode='stopped';b.pending=false;b.readySince=null;b.stopSignalKnown=knownSignalSnapshot(probe);b.stopSignalId=b.stopSignalKnown?probe.signalId||null:null;return set('STOPPED',gh.reason);}
  if(!probe||probe.kind==='missing'){b.readySince=null;return set('MISSING','TAB_MISSING');}
  if(probe.kind==='blocked'){b.mode='paused';b.pending=false;b.readySince=null;return set('PAUSED',probe.reason||'UI_BLOCKED');}
  if(probe.kind==='busy'){b.observedBusy=true;b.readySince=null;b.probeCount=probe.count??null;return set('GENERATING');}
  if((b.config.github.enabled&&!gh)||(gh&&gh.kind!=='ready')){b.readySince=null;return set('WAITING',gh?.reason||'GH_UNKNOWN');}
  if(probe.kind!=='idle'){b.readySince=null;return set('UNKNOWN',probe.reason||'UI_UNKNOWN');}
  b.probeCount=probe.count??null;
  if(b.pending)return set('REVIEW','USER_REVIEW');
  if(b.config.autoContinue){
    // Legacy stops (or stops while the UI was unavailable) have no reliable
    // baseline. Never send a marker that might have preceded the reopening.
    if(b.reopenNeedsBaseline&&knownSignalSnapshot(probe)){
      if(probe.signalId)b.preReopenSignals=[...new Set([...(b.preReopenSignals||[]),probe.signalId])];
      b.reopenNeedsBaseline=false;
    }
    if(probe.signalId&&(b.preReopenSignals||[]).includes(probe.signalId)){b.readySince=null;b.readySignal=null;return set('WAITING','SIGNAL_BEFORE_REOPEN');}
    if(!probe.signalId){b.readySince=null;b.readySignal=null;return set('WAITING',probe.signalReason||'SIGNAL_MISSING');}
    if((b.consumedSignals||[]).includes(probe.signalId)){b.readySince=null;b.readySignal=null;return set('AWAITING_GENERATION','SIGNAL_CONSUMED');}
    if(b.readySignal!==probe.signalId){b.readySignal=probe.signalId;b.readySince=null;}
    if(b.config.maxCycles&&b.cycles>=b.config.maxCycles){b.mode='stopped';return set('STOPPED','MAX_CYCLES');}
  }
  if(b.lastSent&&b.baseline!==null&&!b.observedBusy&&!(Number.isFinite(probe.count)&&probe.count>b.baseline))return set('AWAITING_GENERATION','NO_NEW_ACTIVITY');
  b.baseline=null;b.observedBusy=false;
  if(b.readySince===null)b.readySince=now;
  return now-b.readySince>=b.config.delay*1000?set('READY',b.config.autoContinue?'SIGNAL_READY':'REVIEW_REQUIRED'):set('COOLDOWN');
}

// A reservation is persisted BEFORE any browser action. Ambiguous outcomes never retry it.
export function reserveSignal(a,now=Date.now()){
  if(a.mode!=='running'||a.state!=='READY'||!a.config.autoContinue||!a.readySignal||a.dispatch||a.pending||(a.consumedSignals||[]).includes(a.readySignal)||(a.preReopenSignals||[]).includes(a.readySignal)||a.reopenNeedsBaseline)throw Error('Signal not eligible');
  if(a.config.github.enabled&&a.githubState?.kind!=='ready')throw Error('GitHub not ready');
  if(a.config.maxCycles&&a.cycles>=a.config.maxCycles)throw Error('Cycle limit reached');
  return {...a,dispatch:{signalId:a.readySignal,at:now},consumedSignals:[...(a.consumedSignals||[]),a.readySignal],state:'SENDING',reason:'SIGNAL_RESERVED',lastActivity:now};
}
export function settleSignal(a,result,now=Date.now()){
  if(!a.dispatch)throw Error('Missing send reservation');
  const b={...a,dispatch:null,readySince:null,readySignal:null,lastActivity:now};
  if(result?.kind!=='sent')return {...b,mode:'paused',state:'PAUSED',reason:result?.reason||'SEND_UNCERTAIN'};
  b.cycles++;b.lastSent=now;b.baseline=null;b.observedBusy=false;b.state='AWAITING_GENERATION';b.reason='SIGNAL_SENT';
  if(b.config.maxCycles&&b.cycles>=b.config.maxCycles){b.mode='stopped';b.state='STOPPED';b.reason='MAX_CYCLES';}
  return b;
}
export function recoverSignal(a,now=Date.now()){
  return a.dispatch?settleSignal(a,{reason:'SEND_UNCERTAIN_RESTART'},now):a;
}
// Migrate old configuration without silently starting automation after an update.
export function upgradeAgent(a,now=Date.now()){
  if(typeof a.config.autoContinue==='boolean')return recoverSignal(a,now);
  const b={...a,config:{...a.config,autoContinue:true},consumedSignals:a.consumedSignals||[],readySignal:null,dispatch:null};
  return a.mode==='running'?{...b,mode:'paused',state:'PAUSED',reason:'UPGRADE_RESUME',pending:false,readySince:null,lastActivity:now}:b;
}
