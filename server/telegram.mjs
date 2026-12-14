import {handleOwnerUpdate,ingestReport} from './transport.mjs';
import {isReportSource,receiveBotReport} from './telegram-report.mjs';
import {isGroupReportSource,parseGroupReport} from './group-report.mjs';
import {runUnattendedPass,dueRetries,enqueueRetry,queueDepth,MAX_ATTEMPTS} from './unattended.mjs';

export function createTelegramClient(token,{fetchImpl=globalThis.fetch}={}){
  if(typeof token!=='string'||!/^\d+:[A-Za-z0-9_-]+$/.test(token))throw new Error('Telegram bot token required');
  async function call(method,body){
    let response,result;
    try{
      response=await fetchImpl('https://api.telegram.org/bot'+token+'/'+method,{
        method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),
        redirect:'error',signal:AbortSignal.timeout(35000)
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
export async function pollOnce(client,store,config,adapters){
  const offset=store.snapshot().telegramOffset??0;
  const updates=await client.getUpdates(offset);
  if(!Array.isArray(updates))throw new Error('Invalid Telegram update list');
  let unattendedPass=false;
  for(const update of [...updates].sort((a,b)=>a.update_id-b.update_id)){
    if(!Number.isSafeInteger(update?.update_id)||update.update_id<(store.snapshot().telegramOffset??0))continue;
    if(isReportSource(update,config)){
      const reportOutcome=await receiveBotReport(store,update,config,new Date().toISOString());
      if(reportOutcome.status!=='recorded')
        console.error('Bot report not recorded: update '+update.update_id+
          ' status '+reportOutcome.status);
      await saveBotReportOutcome(store,update,reportOutcome.status);
      unattendedPass=true;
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
      if(status!=='recorded'){
        const labels=(typeof update.message?.text==='string'
          ?update.message.text.replace(/\r\n/g,'\n').trim().split('\n')
          :[]).map(line=>{const colon=line.indexOf(':');
            return (colon>0?line.slice(0,colon):line).trim().slice(0,24)||'(empty)';});
        console.error('Group report not recorded: update '+update.update_id+
          ' status '+status+' lines '+labels.length+' ['+labels.join(' | ')+']');
      }
      await saveBotReportOutcome(store,update,status);
      unattendedPass=true;
      continue; // Never answer a bot report or dispatch it as an owner command.
    }
    if(update?.message&&String(update.message.chat?.id)===String(config.reportGroup?.chatId))
      console.error('Non-report message in report group: update '+update.update_id+
        ' sender '+(update.message.from?.id??'unknown'));
    const outcome=await handleOwnerUpdate(store,update,config,adapters);
    if(!['ignored','duplicate'].includes(outcome.status)){
      try{await client.sendReply(config.owner.chatId,summarize(outcome));}
      catch{await store.transact(state=>{
        const key='telegram:'+update.update_id;
        if(state.commands[key])state.commands[key].replyStatus='failed';
        return state;
      });}
    }
    await store.transact(state=>({...state,telegramOffset:Math.max(state.telegramOffset??0,update.update_id+1)}));
  }
  // A Telegram-triggered report is what puts an agent into the queue; the
  // guarded pass drains that queue one conversation at a time. A retry becomes
  // work again when its scheduled delay has passed, so the poller requeues due
  // retries on every cycle even when no new report arrived. A skipped agent is
  // reported, never silently dropped, and the drain continues past it; an
  // agent that is merely not due yet stays in place without a notification.
  const due=await dueRetries(store);
  for(const key of due)await enqueueRetry(store,key);
  // The queue itself is a work signal: a queued agent must be processed even
  // when no new update arrives and no retry is due, otherwise a requeued or
  // manually restored entry strands until the agent sends another report.
  if((unattendedPass||due.length||queueDepth(store)>0)&&config.browser?.autoContinue===true){
    let pass=await runUnattendedPass(store,config,adapters,Date.now());
    while(pass.processed===1){
      let text;
      if(pass.attempted===1){
        text='Unattended continuation for '+pass.key+' → '+pass.outcome.status+
          (pass.outcome.reason?' ('+pass.outcome.reason+')':'')+
          ' [attempt '+pass.attempts+'/'+MAX_ATTEMPTS+']';
        if(pass.outcome.status!=='sent'&&pass.retryable===false&&
           pass.attempts>=MAX_ATTEMPTS)text+=' gave up';
      }else if(pass.submitted===false){
        text='Unattended continuation for '+pass.key+' not sent: '+
          (pass.skipped??'skipped')+' [attempt '+pass.attempts+'/'+MAX_ATTEMPTS+']';
        if(pass.attempts>=MAX_ATTEMPTS)text+=' gave up';
      }else{
        text='Unattended continuation for '+pass.key+' not sent: '+
          (pass.skipped??'skipped')+(pass.detail?' ('+pass.detail+')':'');
      }
      let notified=true;
      try{await client.sendReply(config.owner.chatId,text);}
      catch{notified=false;
        await store.transact(state=>{
          const item=state.autoContinue?.[pass.key];
          if(item)item.notifyStatus='failed';
          return state;
        });}
      await store.transact(state=>{
        const log=state.autoContinueLog??[];
        for(let index=log.length-1;index>=0;index-=1){
          if(log[index].key===pass.key&&log[index].notified===null){
            const copy=[...log];
            copy[index]={...copy[index],notified};
            return {...state,autoContinueLog:copy};
          }
        }
        return state;
      });
      pass=await runUnattendedPass(store,config,adapters,Date.now());
    }
  }
}
