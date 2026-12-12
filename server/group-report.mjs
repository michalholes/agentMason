import {parseReport} from './core.mjs';

// Offline conversion only. No transport, polling, command dispatch or execution.
// The text layout is a proposed fixture contract, not verified producer compatibility.
export function parseGroupReport(message,source,projects){
  if(!source || !/^[1-9][0-9]*$/.test(String(source.userId)) ||
     !/^-[1-9][0-9]*$/.test(String(source.chatId)))return null;
  if(!['group','supergroup'].includes(message?.chat?.type) ||
     String(message.chat.id)!==String(source.chatId) ||
     message.from?.is_bot!==true ||
     String(message.from.id)!==String(source.userId) ||
     message.forward_origin || message.forward_date || message.via_bot ||
     message.sender_chat)return null;
  if(!Number.isSafeInteger(message.message_id)||message.message_id<1 ||
     typeof message.text!=='string')return null;
  const lines=message.text.replace(/\r\n/g,'\n').trim().split('\n');
  if(lines.length!==4)return null;
  const header=/^([A-Za-z][A-Za-z0-9_-]{0,63})\s*\|\s*([A-Z]+-[0-9]+)\s*\|\s*(A[0-9]+)(?:\s+[–—-]\s+[^\r\n]+)?$/.exec(lines[0]);
  const summary=/^Summary: (.+)$/.exec(lines[2]);
  const next=/^Next(?: step)?: (.+)$/.exec(lines[3]);
  if(!header||!summary||!next||!projects||!Object.hasOwn(projects,header[1]))return null;
  try{
    return parseReport({
      eventId:'tg-group:'+source.chatId+':'+message.message_id,
      project:header[1],packageId:header[2],role:header[3],
      status:lines[1],summary:summary[1],nextStep:next[1]
    });
  }catch{return null;}
}
