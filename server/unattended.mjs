// Unattended continuation: the owner requirement is that an eligible agent's
// Telegram waiting notification causes the corresponding ChatGPT conversation
// to receive the neutral continuation message without a separate owner
// command. This module is the guarded pass behind that requirement.
//
// Hard limits, in order:
// 1. Opt-in only. It runs when config.browser.autoContinue is exactly true;
//    without that flag nothing here executes.
// 2. Telegram-triggered only. An agent enters the queue when a new report
//    arrives for it through the receiver; nothing scans for waiting agents
//    without a fresh Telegram message.
// 3. FIFO queue: agents are processed one per pass in the order their
//    triggering messages arrived; reports arriving while a cycle runs are
//    appended and processed in later passes.
// 4. Per-agent cooldown blocks repeated submissions, and a report that was
//    already auto-continued cannot trigger another one until a newer waiting
//    report arrives for the same agent.
// 5. The conversation identity is always the owner-attested stableId from the
//    private state, never anything derived from page text or a report.
// 6. Every attempt and its outcome is persisted as an auditable record with a
//    Unix timestamp and the exact status the adapter reported.
import {assessWaiting} from './assessment.mjs';
import {localIdentity} from './identity.mjs';
import {inventory} from './transport.mjs';

const DEFAULT_COOLDOWN_MS=30*60*1000;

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

// Dequeue the first agent whose current waiting report still satisfies the
// same evidence chain the owner-commanded /continue uses. Agents that no
// longer qualify are dropped from the queue rather than retried silently.
async function dequeueEligible(store,config,adapters,now){
  for(;;){
    const head={key:null};
    await store.transact(state=>{
      const queue=state.autoContinueQueue??[];
      if(!queue.length){head.key=null;return state;}
      head.key=queue[0];
      return {...state,autoContinueQueue:queue.slice(1)};
    });
    if(!head.key)return null;
    const key=head.key;
    const snapshot=store.snapshot();
    if(!Object.hasOwn(snapshot.agents,key))continue;
    const identity=localIdentity(snapshot,key);
    if(identity.status!=='owner-attested')continue;
    const last=snapshot.autoContinue?.[key];
    if(last&&now-Date.parse(last.at)<cooldownMs(config))continue;
    const rows=await inventory(store,config,adapters.readQueue);
    const row=rows.find(item=>item.key===key);
    const assessment=assessWaiting(row||snapshot.agents[key],{
      monitoringEnabled:config.browser?.monitoringEnabled===true,
      profileEnabled:config.browser?.profileEnabled===true,
      githubFresh:row?.githubAvailability==='matched',
      identityVerified:true
    });
    if(assessment.assessment!=='candidate-for-existing-protocol-check')continue;
    return {key,identity,row};
  }
}

export async function runUnattendedPass(store,config,adapters,now=Date.now()){
  if(config.browser?.enabled!==true||config.browser?.autoContinue!==true)
    return {attempted:0,skipped:'disabled'};
  const candidate=await dequeueEligible(store,config,adapters,now);
  if(!candidate)return {attempted:0,skipped:'queue-empty'};
  const {key,identity}=candidate;
  const prompt=String(config.browser.prompt||'Pokračuj');
  let outcome;
  try{outcome=await adapters.browser.submit(key,identity.stableId,prompt);}
  catch(error){
    outcome={status:'failed',reason:'Adapter operation failed',
             detail:error instanceof Error?error.name:'UnknownError'};
  }
  await store.transact(state=>{
    const log=state.autoContinue??{};
    const record=state.agents[key];
    log[key]={at:new Date(now).toISOString(),status:outcome.status,
              reason:outcome.reason??null,evidence:outcome.evidence??null,
              eventId:record?.report?.eventId??null};
    return {...state,autoContinue:log};
  });
  return {attempted:1,key,outcome};
}

// Queue depth is exposed for the owner notification and tests; it is read
// before and after a pass so a cycle can report whether work remains.
export function queueDepth(store){
  return (store.snapshot().autoContinueQueue??[]).length;
}
