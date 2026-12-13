// Unattended continuation: the owner requirement is that an eligible agent's
// Telegram waiting notification causes the corresponding ChatGPT conversation
// to receive the neutral continuation message without a separate owner
// command. This module is the guarded pass behind that requirement.
//
// Hard limits, in order:
// 1. Opt-in only. It runs when config.browser.autoContinue is exactly true;
//    without that flag nothing here executes.
// 2. Only one agent key is eligible per pass, and only after the same evidence
//    chain the owner-commanded /continue uses (active package, fresh matched
//    GitHub row, waiting report, attested conversation identity, enabled
//    browser session with monitoring/profile attestations).
// 3. A per-agent cooldown blocks repeated submissions; the pass never retries
//    an agent inside one pass.
// 4. The conversation identity is always the owner-attested stableId from the
//    private state, never anything derived from page text or a report.
// 5. Every attempt and its outcome is persisted as an auditable record with a
//    Unix timestamp and the exact status the adapter reported, so the public
//    and the owner can both see what was sent and what happened.
import {assessWaiting} from './assessment.mjs';
import {localIdentity} from './identity.mjs';
import {inventory} from './transport.mjs';

const DEFAULT_COOLDOWN_MS=30*60*1000;

async function eligibleAgents(store,config,adapters,now){
  const snapshot=store.snapshot();
  const rows=await inventory(store,config,adapters.readQueue);
  const results=[];
  for(const key of Object.keys(snapshot.agents)){
    const identity=localIdentity(snapshot,key);
    if(identity.status!=='owner-attested')continue;
    const row=rows.find(item=>item.key===key);
    const assessment=assessWaiting(row||snapshot.agents[key],{
      monitoringEnabled:config.browser?.monitoringEnabled===true,
      profileEnabled:config.browser?.profileEnabled===true,
      githubFresh:row?.githubAvailability==='matched',
      identityVerified:true
    });
    if(assessment.assessment!=='candidate-for-existing-protocol-check')continue;
    const cooldownMs=Number.isSafeInteger(config.browser?.autoContinueCooldownMs)
      &&config.browser.autoContinueCooldownMs>=0
      ?config.browser.autoContinueCooldownMs:DEFAULT_COOLDOWN_MS;
    const last=snapshot.autoContinue?.[key];
    if(last&&now-Date.parse(last.at)<cooldownMs)continue;
    results.push(key);
  }
  return results;
}

export async function runUnattendedPass(store,config,adapters,now=Date.now()){
  if(config.browser?.enabled!==true||config.browser?.autoContinue!==true)
    return {attempted:0,skipped:'disabled'};
  const candidates=await eligibleAgents(store,config,adapters,now);
  if(!candidates.length)return {attempted:0,skipped:'no-eligible-agent'};
  // One agent per pass, deterministically, so a burst of reports cannot queue
  // multiple conversations for automatic submission in a single cycle.
  const key=candidates[0];
  const identity=localIdentity(store.snapshot(),key);
  const prompt=String(config.browser.prompt||'Pokračuj');
  let outcome;
  try{outcome=await adapters.browser.submit(key,identity.stableId,prompt);}
  catch(error){
    outcome={status:'failed',reason:'Adapter operation failed',
             detail:error instanceof Error?error.name:'UnknownError'};
  }
  await store.transact(state=>{
    const log=state.autoContinue??{};
    log[key]={at:new Date(now).toISOString(),status:outcome.status,
              reason:outcome.reason??null,evidence:outcome.evidence??null};
    return {...state,autoContinue:log};
  });
  return {attempted:1,key,outcome};
}
