import {handleOwnerUpdate,ingestReport} from './transport.mjs';
import {isReportSource,receiveBotReport} from './telegram-report.mjs';
import {isGroupReportSource,parseGroupReport} from './group-report.mjs';

export function createTelegramClient(token,{fetchImpl=globalThis.fetch,signal}={}){
  if(typeof token!=='string'||!/^\d+:[A-Za-z0-9_-]+$/.test(token))throw new Error('Telegram bot token required');
  async function call(method,body){
    let response,result;
    try{
      signal?.throwIfAborted();
      const deadline=AbortSignal.timeout(35000);
      response=await fetchImpl('https://api.telegram.org/bot'+token+'/'+method,{
        method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),
        redirect:'error',signal:signal?AbortSignal.any([signal,deadline]):deadline
      });
      result=await response.json();
    }catch{throw new Error('Telegram transport unavailable');}
    if(!response.ok||result?.ok!==true)throw new Error('Telegram API request failed');
    return result.result;
  }
  return {
    getUpdates(offset){return call('getUpdates',{offset,timeout:20,allowed_updates:['message']});},
    sendReply(chatId,text){return call('sendMessage',{chat_id:chatId,text});}
  };
}

function summarize(outcome){
  if(outcome.status!=='completed')return 'AgentMason: '+outcome.status;
  if(outcome.agents)return ['AgentMason inventory',...outcome.agents.map(a=>a.key+': '+a.report.status+' | GitHub: '+(a.githubStatus??'unavailable'))].join('\n').slice(0,4000);
  if(outcome.decisions)return ['AgentMason decision requests',...outcome.decisions.map(a=>a.report.project+'/'+a.report.packageId+'/'+a.report.role)].join('\n').slice(0,4000);
  return 'AgentMason: completed';
}

async function saveBotReportOutcome(store,update,status){
  await store.transact(state=>({...state,
    telegramOffset:Math.max(state.telegramOffset??0,update.update_id+1),
    lastBotReportOutcome:{updateId:update.update_id,status}
  }));
}

// Owner commands, private bot reports, and opt-in group reports are separate paths.
export async function pollOnce(client,store,config,adapters,{signal}={}){
  if(signal?.aborted)return;
  const offset=store.snapshot().telegramOffset??0;
  const updates=await client.getUpdates(offset);
  if(!Array.isArray(updates))throw new Error('Invalid Telegram update list');
  for(const update of [...updates].sort((a,b)=>a.update_id-b.update_id)){
    // Finish the current durable transaction, but leave later updates pending.
    if(signal?.aborted)break;
    if(!Number.isSafeInteger(update?.update_id)||update.update_id<(store.snapshot().telegramOffset??0))continue;
    if(isReportSource(update,config)){
      const reportOutcome=await receiveBotReport(store,update,config,new Date().toISOString());
      await saveBotReportOutcome(store,update,reportOutcome.status);
      continue; // Never answer a bot report or dispatch it as an owner command.
    }
    if(isGroupReportSource(update?.message,config.reportGroup)){
      const report=parseGroupReport(update.message,config.reportGroup,config.projects);
      let status='rejected';
      if(report){
        try{
          const result=await ingestReport(store,report,new Date().toISOString(),config);
          status=result.duplicate?'duplicate':'recorded';
        }catch(error){
          if(error.message==='Conflicting event ID')status='conflict';
          else throw error; // Do not advance the offset after a storage failure.
        }
      }
      await saveBotReportOutcome(store,update,status);
      continue; // Never answer a bot report or dispatch it as an owner command.
    }
    const outcome=await handleOwnerUpdate(store,update,config,adapters);
    if(!['ignored','duplicate'].includes(outcome.status)){
      try{
        signal?.throwIfAborted();
        await client.sendReply(config.owner.chatId,summarize(outcome));
      }
      catch{await store.transact(state=>{
        const key='telegram:'+update.update_id;
        if(state.commands[key])state.commands[key].replyStatus='failed';
        return state;
      });}
    }
    await store.transact(state=>({...state,telegramOffset:Math.max(state.telegramOffset??0,update.update_id+1)}));
  }
}
