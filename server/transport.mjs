import {applyReport,parseOwnerCommand,reconcileAgent} from './core.mjs';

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
  return config;
}

// This function is called by explicitly configured report adapters.
// Telegram messages from arbitrary senders are never routed here.
export async function ingestReport(store,report,receivedAt,config){
  if(!Object.hasOwn(config.projects,report?.project))throw new Error('Unknown project');
  let duplicate;
  await store.transact(state=>{
    const result=applyReport(state,report,receivedAt);
    duplicate=result.duplicate;
    return result.state;
  });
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
    else {
      const record=store.snapshot().agents[command.target];
      outcome=record?await adapters.browser.open(command.target):{status:'unavailable',reason:'Unknown local agent'};
    }
  }catch{outcome={status:'failed',reason:'Adapter operation failed'};}
  await store.transact(state=>{
    state.commands[command.id]={command,status:outcome.status};
    return state;
  });
  return outcome;
}
