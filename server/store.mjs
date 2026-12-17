import {mkdir,readFile,open,rename,unlink} from 'node:fs/promises';
import {dirname} from 'node:path';
import {randomUUID} from 'node:crypto';
import {initialState,parseReport} from './core.mjs';
import {isDeepStrictEqual} from 'node:util';

const object=value=>value!==null && typeof value==='object' && !Array.isArray(value) &&
  [Object.prototype,null].includes(Object.getPrototypeOf(value));
const timestamp=value=>typeof value==='string' && Number.isFinite(Date.parse(value));
const agentKey=/^[A-Za-z][A-Za-z0-9_-]{0,63}\/[A-Z]+-[0-9]+\/A[0-9]+$/;
const nonnegative=value=>Number.isSafeInteger(value)&&value>=0;
const invalid=section=>{throw new Error('Invalid inventory section: '+section);};

function validateRecord(record,section){
  if(!object(record)||!timestamp(record.receivedAt))invalid(section);
  let report;
  try{report=parseReport(record.report);}catch{invalid(section);}
  if(!isDeepStrictEqual(report,record.report))invalid(section);
  return report;
}

export function validateState(value) {
  if (!object(value) || value.schema!==1) throw new Error('Unsupported inventory schema');
  for(const key of ['events','agents','decisions','commands']){
    if(!object(value[key]))invalid(key);
  }
  for(const [key,record] of Object.entries(value.events)){
    const report=validateRecord(record,'events');
    if(key!=='event:'+report.eventId)invalid('events');
  }
  for(const section of ['agents','decisions']){
    for(const [key,record] of Object.entries(value[section])){
      const report=validateRecord(record,section);
      const eventKey='event:'+report.eventId;
      if(!Object.hasOwn(value.events,eventKey)||!isDeepStrictEqual(value.events[eventKey],record))invalid(section);
      if(section==='agents' && key!==[report.project,report.packageId,report.role].join('/'))invalid(section);
      if(section==='decisions' && (key!==eventKey||report.status!=='Decision required'))invalid(section);
    }
  }
  for(const [key,record] of Object.entries(value.commands)){
    const command=record?.command;
    const match=/^telegram:(0|[1-9][0-9]*)$/.exec(key);
    if(!object(record)||!object(command)||!match||!nonnegative(Number(match[1]))||
       command.id!==key||!['status','decisions','open','check','continue'].includes(command.action)||
       (['open','continue'].includes(command.action)?(typeof command.target!=='string'||!agentKey.test(command.target)):command.target!==null)||
       !['received','completed','unavailable','failed','refused','available','opened','sent','not-found'].includes(record.status)||
       (Object.hasOwn(record,'replyStatus')&&record.replyStatus!=='failed'))invalid('commands');
  }
  if(Object.hasOwn(value,'identities')){
    if(!object(value.identities))invalid('identities');
    const seen=new Set();
    for(const [key,item] of Object.entries(value.identities)){
      if(!Object.hasOwn(value.agents,key)||!object(item)||
         typeof item.stableId!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(item.stableId)||
         !timestamp(item.verifiedAt)||!['manual-supervisor','auto-discovery'].includes(item.source)||
         seen.has(item.stableId))invalid('identities');
      seen.add(item.stableId);
    }
  }
  if(Object.hasOwn(value,'telegramOffset')&&!nonnegative(value.telegramOffset))invalid('telegramOffset');
  if(Object.hasOwn(value,'autoContinue')){
    if(!object(value.autoContinue))invalid('autoContinue');
    const seen=new Set();
    for(const [key,item] of Object.entries(value.autoContinue)){
      if(!Object.hasOwn(value.agents,key)||!object(item)||!timestamp(item.at)||
         !['available','opened','sent','not-found','failed','unavailable','refused'].includes(item.status)||
         (Object.hasOwn(item,'reason')&&item.reason!==null&&typeof item.reason!=='string')||
         (Object.hasOwn(item,'evidence')&&item.evidence!==null&&typeof item.evidence!=='string')||
         (Object.hasOwn(item,'eventId')&&item.eventId!==null&&typeof item.eventId!=='string')||
         (Object.hasOwn(item,'identitySource')&&item.identitySource!==null&&typeof item.identitySource!=='string')||
         (Object.hasOwn(item,'githubStatus')&&item.githubStatus!==null&&typeof item.githubStatus!=='string')||
         (Object.hasOwn(item,'detail')&&item.detail!==null&&typeof item.detail!=='string')||
         (Object.hasOwn(item,'attempts')&&(!nonnegative(item.attempts)||item.attempts>1000))||
         (Object.hasOwn(item,'retryAt')&&item.retryAt!==null&&!timestamp(item.retryAt))||
         (Object.hasOwn(item,'retryable')&&typeof item.retryable!=='boolean')||
         seen.has(key))invalid('autoContinue');
      seen.add(key);
    }
  }
  if(Object.hasOwn(value,'autoContinueLog')){
    if(!Array.isArray(value.autoContinueLog)||value.autoContinueLog.length>100)
      invalid('autoContinueLog');
    for(const item of value.autoContinueLog){
      if(!object(item)||!timestamp(item.at)||typeof item.key!=='string'||
         !Object.hasOwn(value.agents,item.key)||!['attempt','skip'].includes(item.kind)||
         (item.status!==null&&typeof item.status!=='string')||
         (item.reason!==null&&typeof item.reason!=='string')||
         (item.eventId!==null&&typeof item.eventId!=='string')||
         (item.detail!==null&&typeof item.detail!=='string')||
         (item.attempts!==null&&(!nonnegative(item.attempts)||item.attempts>1000))||
         (item.retryAt!==null&&!timestamp(item.retryAt))||
         (item.notified!==null&&typeof item.notified!=='boolean'))invalid('autoContinueLog');
    }
  }
  if(Object.hasOwn(value,'autoContinueQueue')){
    if(!Array.isArray(value.autoContinueQueue))invalid('autoContinueQueue');
    const seen=new Set();
    for(const [index,key] of value.autoContinueQueue.entries()){
      if(typeof key!=='string'||!Object.hasOwn(value.agents,key)||seen.has(key))invalid('autoContinueQueue');
      seen.add(key);
    }
  }
  if(Object.hasOwn(value,'lastBotReportOutcome')){
    const item=value.lastBotReportOutcome;
    if(!object(item)||!nonnegative(item.updateId)||
       !['recorded','duplicate','rejected','conflict'].includes(item.status)||
       !nonnegative(value.telegramOffset)||item.updateId>=value.telegramOffset)invalid('lastBotReportOutcome');
  }
  return value;
}

// One service process per state file. Serialize transactions within the process.
export async function openStore(path) {
  await mkdir(dirname(path),{recursive:true,mode:0o700});
  let state;
  try {state=validateState(JSON.parse(await readFile(path,'utf8')));}
  catch(error){if(error.code!=='ENOENT')throw error;state=initialState();}
  let tail=Promise.resolve();
  async function persist(next){
    validateState(next);
    const temporary=path+'.'+randomUUID()+'.tmp';
    let handle;
    try {
      handle=await open(temporary,'wx',0o600);
      await handle.writeFile(JSON.stringify(next)+'\n','utf8');
      await handle.sync();
      await handle.close();handle=null;
      await rename(temporary,path);
    } finally {
      if(handle) await handle.close();
      await unlink(temporary).catch(error=>{if(error.code!=='ENOENT')throw error;});
    }
  }
  return {
    snapshot:()=>structuredClone(state),
    transact(fn){
      const work=tail.then(async()=>{
        const next=await fn(structuredClone(state));
        await persist(next);
        state=structuredClone(next);
        return state;
      });
      tail=work.catch(()=>{});
      return work;
    }
  };
}
