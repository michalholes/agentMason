import {applyReport,parseOwnerCommand,reconcileAgent} from './core.mjs';
import {assessSearch,assessWaiting} from './assessment.mjs';
import {localIdentity} from './identity.mjs';
import {enqueueReport} from './unattended.mjs';

export function validateProjects(projects){
  if(!projects || typeof projects!=='object' || Array.isArray(projects))throw new Error('Project mappings required');
  for(const [name,project] of Object.entries(projects)){
    if(!/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(name) ||
       !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(project?.repository) ||
       !/^[A-Za-z0-9_/-]+\.json$/.test(project?.queuePath))throw new Error('Invalid project mapping');
  }
  return projects;
}

export function validateConfig(config){
  if (!config || !/^[1-9][0-9]*$/.test(String(config.owner?.userId)) ||
      !/^[1-9][0-9]*$/.test(String(config.owner?.chatId))) throw new Error('Explicit private owner identity required');
  validateProjects(config.projects);
  if(config.reportBot!==undefined){
    const source=config.reportBot;
    if(!source || !/^[1-9][0-9]*$/.test(String(source.userId)) ||
       !/^[1-9][0-9]*$/.test(String(source.chatId)) ||
       String(source.userId)===String(config.owner.userId) || String(source.chatId)===String(config.owner.chatId))
      throw new Error('Distinct private report bot identity required');
  }
  if(config.reportGroup!==undefined){
    const source=config.reportGroup;
    if(!source || !/^[1-9][0-9]*$/.test(String(source.userId)) ||
       !/^-[1-9][0-9]*$/.test(String(source.chatId)) ||
       String(source.userId)===String(config.owner.userId))
      throw new Error('Distinct group report bot identity required');
  }
  validateBrowser(config.browser);
  return config;
}

// Optional supervised browser section. Every field is local and non-secret;
// an explicit enabled session with an absolute persistent profile is required
// before any browser action can be attempted.
function validateBrowser(browser){
  if(browser===undefined)return;
  if(!browser||typeof browser!=='object'||Array.isArray(browser))throw new Error('Invalid browser configuration');
  for(const name of ['enabled','headless','monitoringEnabled','profileEnabled'])
    if(browser[name]!==undefined&&typeof browser[name]!=='boolean')throw new Error('Invalid browser configuration');
  for(const name of ['profilePath','executable','python','pythonPath','display','xauthority','prompt']){
    const value=browser[name];
    if(value===undefined)continue;
    if(typeof value!=='string'||!value.trim()||value.length>512||/[\0\r\n]/.test(value))
      throw new Error('Invalid browser configuration');
  }
  if(browser.profilePath!==undefined&&!browser.profilePath.startsWith('/'))
    throw new Error('Browser profile path must be absolute');
  if(browser.enabled===true&&typeof browser.profilePath!=='string')
    throw new Error('Browser profile path required');
  if(browser.timeoutMs!==undefined&&
     (!Number.isInteger(browser.timeoutMs)||browser.timeoutMs<5000||browser.timeoutMs>600000))
    throw new Error('Invalid browser configuration');
  if(browser.graceMs!==undefined&&
     (!Number.isInteger(browser.graceMs)||browser.graceMs<0||browser.graceMs>600000))
    throw new Error('Invalid browser configuration');
  if(browser.challengeWaitMs!==undefined&&
     (!Number.isInteger(browser.challengeWaitMs)||browser.challengeWaitMs<0||browser.challengeWaitMs>600000))
    throw new Error('Invalid browser configuration');
}

// This function is called by explicitly configured report adapters.
// Telegram messages from arbitrary senders are never routed here.
// A recorded (non-duplicate) waiting report puts its agent into the
// unattended continuation queue; duplicate reports never enqueue work.
export async function ingestReport(store,report,receivedAt,config){
  if(!Object.hasOwn(config.projects,report?.project))throw new Error('Unknown project');
  let duplicate,eventId,key;
  await store.transact(state=>{
    const result=applyReport(state,report,receivedAt);
    duplicate=result.duplicate;
    return result.state;
  });
  if(!duplicate){
    const snapshot=store.snapshot();
    eventId=report.eventId;
    key=Object.keys(snapshot.agents).find(item=>{
      const record=snapshot.agents[item];
      return record?.report?.eventId===eventId&&
             record?.report?.status==='Waiting for Continue';
    })??null;
    if(key)await enqueueReport(store,key,eventId);
  }
  return {duplicate};
}

export async function inventory(store,config,readQueue){
  const snapshot=store.snapshot();
  const queues=new Map();
  return Promise.all(Object.entries(snapshot.agents).map(async([key,record])=>{
    const project=Object.hasOwn(config.projects,record.report.project)?config.projects[record.report.project]:null;
    if(!project)return {key,...reconcileAgent(record,null)};
    if(!queues.has(record.report.project)){
      queues.set(record.report.project,Promise.resolve().then(()=>readQueue(project)).catch(()=>null));
    }
    return {key,...reconcileAgent(record,await queues.get(record.report.project))};
  }));
}

export async function handleOwnerUpdate(store,update,config,adapters){
  const command=parseOwnerCommand(update,config.owner);
  if(!command)return {status:'ignored'};
  let duplicate=false;
  await store.transact(state=>{
    if(Object.hasOwn(state.commands,command.id)){duplicate=true;return state;}
    state.commands[command.id]={command,status:'received'};
    return state;
  });
  if(duplicate)return {status:'duplicate'};
  let outcome;
  try{
    if(command.action==='status')outcome={status:'completed',agents:await inventory(store,config,adapters.readQueue)};
    else if(command.action==='decisions')outcome={status:'completed',decisions:Object.values(store.snapshot().decisions)};
    else if(command.action==='check')outcome=await adapters.browser.check();
    else if(command.action==='open')outcome=await openConversation(store,config,adapters,command.target);
    else if(command.action==='continue')outcome=await continueConversation(store,config,adapters,command.target);
    else outcome={status:'unavailable',reason:'Unsupported command'};
  }catch{outcome={status:'failed',reason:'Adapter operation failed'};}
  await store.transact(state=>{
    state.commands[command.id]={command,status:outcome.status};
    return state;
  });
  return outcome;
}

// Opening a conversation requires an owner-attested stable identity. Page text
// is never used as an identity, so only an attestation can produce a verified
// match for assessSearch.
async function openConversation(store,config,adapters,key){
  const snapshot=store.snapshot();
  if(!Object.hasOwn(snapshot.agents,key))return {status:'unavailable',reason:'Unknown local agent'};
  const identity=localIdentity(snapshot,key);
  const matches=identity.status==='owner-attested'
    ?[{stableId:identity.stableId,supervisorVerified:true}]:[];
  if(assessSearch(matches,identity.stableId).status!=='verified')
    return {status:'unavailable',reason:'Conversation identity unverified'};
  return adapters.browser.open(key,identity.stableId);
}

// Sending a neutral continuation stays an owner command. It requires the same
// evidence as the existing protocol: an explicit browser session, owner
// attestations for the extension-side monitoring and profile flags, a fresh
// matched GitHub status in an active package, a waiting report and an
// attested conversation identity. Eligibility is not execution: the adapter
// still reports unavailable, not-found or failed without pretending otherwise.
async function continueConversation(store,config,adapters,key){
  if(config.browser?.enabled!==true)return {status:'unavailable',reason:'Browser automation not enabled'};
  const snapshot=store.snapshot();
  if(!Object.hasOwn(snapshot.agents,key))return {status:'unavailable',reason:'Unknown local agent'};
  const identity=localIdentity(snapshot,key);
  const rows=await inventory(store,config,adapters.readQueue);
  const row=rows.find(item=>item.key===key);
  const assessment=assessWaiting(row||snapshot.agents[key],{
    monitoringEnabled:config.browser?.monitoringEnabled===true,
    profileEnabled:config.browser?.profileEnabled===true,
    githubFresh:row?.githubAvailability==='matched',
    identityVerified:identity.status==='owner-attested'
  });
  if(assessment.assessment!=='candidate-for-existing-protocol-check')
    return {status:'refused',reason:assessment.reasons.join('; ')||'Not eligible for continuation'};
  return adapters.browser.submit(key,identity.stableId,String(config.browser.prompt||'Pokračuj'));
}
