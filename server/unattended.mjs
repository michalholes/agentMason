// Unattended continuation: every agent that reports a waiting state through
// Telegram gets the neutral continuation message in its own conversation,
// without a separate owner command and without being selected or filtered.
//
// Hard limits, in order:
// 1. Opt-in only. It runs when config.browser.autoContinue is exactly true;
//    without that flag nothing here executes. Nothing ever scans for waiting
//    agents without a fresh Telegram report or a due retry.
// 2. FIFO queue: an agent enters the queue when its report arrives; agents are
//    processed strictly one per pass in arrival order, and reports arriving
//    while a cycle runs are appended for later passes.
// 3. Acceptance is the report itself. No agent is skipped for its package
//    status: a recorded "Waiting for Continue" report from any agent is work.
// 4. The conversation is resolved, never guessed. An owner-attested identity
//    wins; otherwise the adapter's discovery resolves the conversation from
//    the agent key. When several conversations carry the package in their
//    title, the newest is selected and the selection is reported; only when no
//    title matches at all is the agent reported and left waiting.
// 5. Per-agent cooldown blocks repeated submissions, and a report that was
//    already auto-continued cannot trigger another one until a newer waiting
//    report arrives for the same agent. A failed attempt is retried on a
//    short schedule (2 minutes, then 5 minutes, at most three attempts); a
//    failure that only the owner can fix is never retried.
// 6. Every attempt and its outcome is persisted as an auditable record with a
//    Unix timestamp, the attempt number, the retry schedule and the exact
//    status the adapter reported.
import {localIdentity,recordDiscoveredIdentity} from './identity.mjs';

const DEFAULT_COOLDOWN_MS=30*60*1000;
export const MAX_ATTEMPTS=3;
const RETRY_DELAYS_MS=[2*60_000,5*60_000];
const FAILURE_STATUSES=new Set(['not-found','failed','unavailable']);
// Failures whose fix is a human action; retrying them only delays the notice.
// A locked profile is transient (the holder goes away), so it retries.
const OWNER_ACTION_PATTERN=/human-verification|session-not-signed-in/;
// Conversation-resolution failures that a later pass can plausibly resolve.
const RESOLUTION_RETRIES=new Set(['no-conversation-found','conversation-discovery-failed',
  'ambiguous-conversation-match','conversation-identity-conflict']);

// One Telegram report makes its agent a queue candidate. The evidence chain is
// checked at dequeue time, so a stale report can never reach the browser.
export async function enqueueReport(store,key,eventId,now=Date.now()){
  const result={queued:false,reason:'unknown-agent'};
  await store.transact(state=>{
    if(!state.agents[key]){result.queued=false;result.reason='unknown-agent';return state;}
    const queue=state.autoContinueQueue??[];
    if(queue.includes(key)){result.queued=false;result.reason='already-queued';return state;}
    const last=state.autoContinue?.[key];
    // A report whose eventId was already continued is not new work; only a
    // different (newer) eventId enters the queue.
    if(last&&last.eventId&&last.eventId===eventId){
      result.queued=false;result.reason='already-continued';return state;
    }
    result.queued=true;result.reason=null;
    return {...state,autoContinueQueue:[...queue,key]};
  });
  return result;
}

function cooldownMs(config){
  return Number.isSafeInteger(config.browser?.autoContinueCooldownMs)
    &&config.browser.autoContinueCooldownMs>=0
    ?config.browser.autoContinueCooldownMs:DEFAULT_COOLDOWN_MS;
}

// Failed attempts are counted per report: an older record without a counter
// (pre-retry release) counts as its one failed attempt.
function attemptsOf(last){
  if(Number.isSafeInteger(last?.attempts))return Math.max(0,last.attempts);
  return last&&FAILURE_STATUSES.has(last.status)?1:0;
}

function isRetryable(last){
  return Boolean(last)&&FAILURE_STATUSES.has(last.status)&&last.retryable!==false;
}

// A failed attempt is due again after its scheduled delay; a legacy record
// without a schedule is due immediately.
export async function dueRetries(store,now=Date.now()){
  const snapshot=store.snapshot();
  const queued=new Set(snapshot.autoContinueQueue??[]);
  return Object.entries(snapshot.autoContinue??{}).filter(([key,last])=>{
    if(!isRetryable(last)||attemptsOf(last)>=MAX_ATTEMPTS)return false;
    if(last.retryAt&&now<Date.parse(last.retryAt))return false;
    const record=snapshot.agents[key];
    if(!record||record.report?.status!=='Waiting for Continue')return false;
    if(last.eventId&&last.eventId!==record.report.eventId)return false;
    return !queued.has(key);
  }).map(([key])=>key);
}

// Put a due retry back into the queue behind everything already waiting, so a
// retry never overtakes a fresh report.
export async function enqueueRetry(store,key){
  return store.transact(state=>{
    const queue=state.autoContinueQueue??[];
    if(queue.includes(key)||!state.agents[key])return state;
    return {...state,autoContinueQueue:[...queue,key]};
  });
}

// Pop exactly one agent from the head of the FIFO queue.
async function takeNextQueued(store){
  const head={key:null};
  await store.transact(state=>{
    const queue=state.autoContinueQueue??[];
    if(!queue.length){head.key=null;return state;}
    head.key=queue[0];
    return {...state,autoContinueQueue:queue.slice(1)};
  });
  return head.key;
}

// Return an agent to the head of the queue without changing its position; used
// when the agent is simply not due yet.
async function requeueFirst(store,key){
  await store.transact(state=>{
    const queue=state.autoContinueQueue??[];
    if(queue.includes(key))return state;
    return {...state,autoContinueQueue:[key,...queue]};
  });
}

// The conversation for an agent is resolved from the agent key alone: the
// owner-attested identity when one exists, otherwise the adapter's discovery.
// A conversation already bound to a different agent is never shared.
async function resolveConversation(store,config,adapters,key,now){
  const snapshot=store.snapshot();
  const attested=localIdentity(snapshot,key);
  if(attested.status==='owner-attested')
    return {status:'resolved',identity:attested,source:'attested',detail:null};
  const report=snapshot.agents[key]?.report??{};
  const query=[report.packageId,report.role].filter(Boolean).join(' ').trim();
  if(!query)
    return {status:'unresolved',reason:'conversation-query-unavailable',detail:null};
  if(typeof adapters.browser?.discover!=='function')
    return {status:'unresolved',reason:'conversation-discovery-unavailable',detail:null};
  let found;
  try{found=await adapters.browser.discover(query,key);}
  catch{found={status:'failed'};}
  if(found?.status==='ambiguous')
    return {status:'unresolved',reason:'ambiguous-conversation-match',detail:null};
  if(found?.status==='not-found')
    return {status:'unresolved',reason:'no-conversation-found',
            detail:found.detail??null};
  if(found?.status!=='discovered'||typeof found.stableId!=='string'||!found.stableId)
    return {status:'unresolved',reason:'conversation-discovery-failed',
            detail:found?.detail??null};
  try{
    await recordDiscoveredIdentity(store,key,{
      stableId:found.stableId,verifiedAt:new Date(now).toISOString()});
  }catch{return {status:'unresolved',reason:'conversation-identity-conflict',detail:null};}
  return {status:'resolved',identity:localIdentity(store.snapshot(),key),
          source:'discovered',detail:found.detail??null};
}

// Best-effort context only: the pass never depends on the GitHub queue read,
// because acceptance is the Telegram report and not a package status.
async function githubContext(store,config,adapters,key){
  if(typeof adapters.readQueue!=='function'||!config.projects)return null;
  try{
    const snapshot=store.snapshot();
    const report=snapshot.agents[key]?.report??{};
    const project=config.projects[report.project];
    if(!project)return null;
    const queue=await adapters.readQueue(project);
    const row=(queue?.packages??[]).find(item=>item.id===report.packageId);
    return row?{status:row.status??null,role:row.role??null}:null;
  }catch{return null;}
}

// Decide what the dequeued agent gets. A skip never becomes a send and never
// writes an attempt record, so a skipped agent cannot extend its cooldown.
// Not-due agents are put back in place; everything else is terminal and gets
// reported once.
async function evaluate(store,config,adapters,key,now){
  const snapshot=store.snapshot();
  const record=snapshot.agents[key];
  if(!record)return {status:'skip',reason:'unknown-agent'};
  if(record.report?.status!=='Waiting for Continue')return {status:'skip',reason:'not-waiting'};
  const last=snapshot.autoContinue?.[key];
  const sameReport=Boolean(last?.eventId&&last.eventId===record.report.eventId);
  if(sameReport&&last.status==='sent')return {status:'skip',reason:'already-continued'};
  if(sameReport&&last.retryable===false&&FAILURE_STATUSES.has(last.status))
    return {status:'skip',reason:'gave-up'};
  const attempts=sameReport?attemptsOf(last):0;
  if(sameReport&&isRetryable(last)&&attempts<MAX_ATTEMPTS){
    if(last.retryAt&&now<Date.parse(last.retryAt))
      return {status:'skip',reason:'retry-waiting',requeue:true};
  }else if(last?.at&&now-Date.parse(last.at)<cooldownMs(config))
    return {status:'skip',reason:'cooldown',requeue:true};
  if(config.browser?.monitoringEnabled!==true||config.browser?.profileEnabled!==true)
    return {status:'skip',reason:'monitoring-disabled'};
  const conversation=await resolveConversation(store,config,adapters,key,now);
  if(conversation.status!=='resolved'){
    // A resolution failure is a failed attempt on the retry schedule: the
    // conversation can appear or the search can answer late, and a waiting
    // agent must not be stranded by one bad moment.
    if(RESOLUTION_RETRIES.has(conversation.reason))
      return {status:'resolution-failed',reason:conversation.reason,
              detail:conversation.detail,attempts};
    return {status:'skip',reason:conversation.reason,detail:conversation.detail};
  }
  return {status:'ready',identity:conversation.identity,source:conversation.source,
          attempts,discoveryDetail:conversation.detail};
}

// Every attempt and every terminal skip is persisted in a capped log, so a
// failure is diagnosable even after the per-agent record is overwritten.
function appendHistory(state,entry){
  const log=state.autoContinueLog??[];
  return {...state,autoContinueLog:[...log.slice(-99),entry]};
}

async function recordOutcome(store,key,record,kind){
  await store.transact(state=>{
    const log=state.autoContinue??{};
    log[key]=record;
    return appendHistory({...state,autoContinue:log},{
      at:record.at,key,kind,status:record.status??null,reason:record.reason??null,
      eventId:record.eventId??null,attempts:record.attempts??null,
      retryAt:record.retryAt??null,detail:record.detail??null,notified:null});
  });
}

async function recordSkip(store,key,now,reason,detail){
  const eventId=store.snapshot().agents[key]?.report?.eventId??null;
  await store.transact(state=>appendHistory(state,{
    at:new Date(now).toISOString(),key,kind:'skip',status:null,reason,
    eventId,attempts:null,retryAt:null,detail:detail??null,notified:null}));
}

export async function runUnattendedPass(store,config,adapters,now=Date.now()){
  if(config.browser?.enabled!==true||config.browser?.autoContinue!==true)
    return {attempted:0,processed:0,skipped:'disabled'};
  const key=await takeNextQueued(store);
  if(!key)return {attempted:0,processed:0,skipped:'queue-empty'};
  const verdict=await evaluate(store,config,adapters,key,now);
  if(verdict.status==='skip'){
    if(verdict.requeue){
      await requeueFirst(store,key);
      return {attempted:0,processed:0,requeued:true,key,skipped:verdict.reason};
    }
    await recordSkip(store,key,now,verdict.reason,verdict.detail);
    return {attempted:0,processed:1,key,skipped:verdict.reason,detail:verdict.detail};
  }
  if(verdict.status==='resolution-failed'){
    const attempts=verdict.attempts+1;
    const eventId=store.snapshot().agents[key]?.report?.eventId??null;
    const record={
      at:new Date(now).toISOString(),status:'failed',reason:verdict.reason,
      evidence:null,eventId,identitySource:null,githubStatus:null,
      detail:verdict.detail??null,attempts,retryable:true,
      retryAt:attempts<MAX_ATTEMPTS
        ?new Date(now+RETRY_DELAYS_MS[attempts-1]).toISOString():null};
    await recordOutcome(store,key,record,'attempt');
    return {attempted:0,submitted:false,processed:1,key,skipped:verdict.reason,
            detail:verdict.detail??null,attempts,retryable:true,
            retryAt:record.retryAt};
  }
  const github=await githubContext(store,config,adapters,key);
  const prompt=String(config.browser.prompt||'Pokračuj');
  const eventId=store.snapshot().agents[key]?.report?.eventId??null;
  let outcome;
  try{outcome=await adapters.browser.submit(key,verdict.identity.stableId,prompt);}
  catch(error){
    outcome={status:'failed',reason:'Adapter operation failed',
             detail:error instanceof Error?error.name:'UnknownError'};
  }
  const attempts=verdict.attempts+1;
  const retryable=outcome.status!=='sent'&&FAILURE_STATUSES.has(outcome.status)
    &&!(typeof outcome.reason==='string'&&OWNER_ACTION_PATTERN.test(outcome.reason));
  const record={
    at:new Date(now).toISOString(),status:outcome.status,
    reason:outcome.reason??null,evidence:outcome.evidence??null,
    eventId,identitySource:verdict.source,
    githubStatus:github?.status??null,
    detail:outcome.detail??verdict.discoveryDetail??null,
    attempts,retryable,
    retryAt:retryable&&attempts<MAX_ATTEMPTS
      ?new Date(now+RETRY_DELAYS_MS[attempts-1]).toISOString():null
  };
  await recordOutcome(store,key,record,'attempt');
  return {attempted:1,processed:1,key,outcome,attempts,retryable,
          retryAt:record.retryAt,identitySource:verdict.source,
          githubStatus:github?.status??null};
}

// Queue depth is exposed for the owner notification and tests; it is read
// before and after a pass so a cycle can report whether work remains.
export function queueDepth(store){
  return (store.snapshot().autoContinueQueue??[]).length;
}
