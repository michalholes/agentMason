import {parseReport} from './core.mjs';
import {ingestReport} from './transport.mjs';

export const REPORT_PREFIX='AM_REPORT_V1\n';

// Only a deliberately configured private bot-to-bot conversation is accepted.
// No report is a command, and this adapter never sends a reply.
export function isReportSource(update,config){
  const source=config.reportBot;
  const message=update?.message;
  return Boolean(source && message && message.chat?.type==='private' &&
    message.from?.is_bot===true &&
    String(message.from.id)===String(source.userId) &&
    String(message.chat.id)===String(source.chatId) &&
    !message.forward_origin && !message.forward_date && !message.via_bot &&
    !message.sender_chat);
}

export async function receiveBotReport(store,update,config,receivedAt){
  if(!isReportSource(update,config))return {status:'ignored'};
  const body=update.message.text;
  let report;
  try{
    if(typeof body!=='string'||!body.startsWith(REPORT_PREFIX))throw new Error('Invalid envelope');
    report=parseReport(JSON.parse(body.slice(REPORT_PREFIX.length)));
    if(!Object.hasOwn(config.projects,report.project))throw new Error('Unknown project');
  }catch{return {status:'rejected'};}
  try{
    const result=await ingestReport(store,report,receivedAt,config);
    return {status:result.duplicate?'duplicate':'recorded'};
  }catch(error){
    if(error.message==='Conflicting event ID')return {status:'conflict'};
    throw error; // Storage failure must not acknowledge or discard the update.
  }
}
