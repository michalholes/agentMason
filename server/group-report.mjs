import {parseReport} from './core.mjs';

export const GROUP_REPORT_PREFIX='AM_GROUP_REPORT_V1\n';

export function isGroupReportSource(message,source){
  return Boolean(source && /^[1-9][0-9]*$/.test(String(source.userId)) &&
    /^-[1-9][0-9]*$/.test(String(source.chatId)) &&
    ['group','supergroup'].includes(message?.chat?.type) &&
    String(message.chat.id)===String(source.chatId) &&
    message.from?.is_bot===true &&
    String(message.from.id)===String(source.userId) &&
    !message.sender_chat);
}

function parseVersioned(lines){
  if(lines.length!==7 || lines[0]!=='AM_GROUP_REPORT_V1')return null;
  const project=/^Project: ([A-Za-z][A-Za-z0-9_-]{0,63})$/.exec(lines[1]);
  const packageId=/^Package: ([A-Z]+-[0-9]+)$/.exec(lines[2]);
  const role=/^Role: (A[0-9]+)$/.exec(lines[3]);
  const status=/^Status: (.+)$/.exec(lines[4]);
  const summary=/^Summary: (.+)$/.exec(lines[5]);
  const nextStep=/^Next step: (.+)$/.exec(lines[6]);
  if(!project||!packageId||!role||!status||!summary||!nextStep)return null;
  return {project:project[1],packageId:packageId[1],role:role[1],status:status[1],summary:summary[1],nextStep:nextStep[1]};
}

function parseLegacy(lines){
  if(lines.length!==4)return null;
  const header=/^([A-Za-z][A-Za-z0-9_-]{0,63})\s*\|\s*([A-Z]+-[0-9]+)\s*\|\s*(A[0-9]+)(?:\s+[–—-]\s+[^\r\n]+)?$/.exec(lines[0]);
  const status=/^(?:Status|Stav): (.+)$/.exec(lines[1]);
  const summary=/^(?:Summary|Zhrnutie): (.+)$/.exec(lines[2]);
  const nextStep=/^Next(?: step)?: (.+)$/.exec(lines[3]);
  const summaryText=summary?summary[1]:lines[2].trim();
  if(!header||!nextStep||!summaryText || (/^(?:Summary|Zhrnutie):/.test(lines[2])&&!summary))return null;
  return {project:header[1],packageId:header[2],role:header[3],status:status?status[1]:lines[1],summary:summaryText,nextStep:nextStep[1]};
}

// Telegram text is converted to inert report data; no commands are dispatched here.
export function parseGroupReport(message,source,projects){
  if(!isGroupReportSource(message,source) || message.forward_origin || message.forward_date ||
     message.is_automatic_forward || message.via_bot || !Number.isSafeInteger(message.message_id) ||
     message.message_id<1 || typeof message.text!=='string')return null;
  const lines=message.text.replace(/\r\n/g,'\n').trim().split('\n');
  const report=lines[0]==='AM_GROUP_REPORT_V1'?parseVersioned(lines):parseLegacy(lines);
  // Reject empty content after whitespace normalization in either wire format.
  // Preserve non-empty labelled text verbatim for existing event deduplication.
  if(!report || !report.summary.trim() || !report.nextStep.trim() ||
     !projects || !Object.hasOwn(projects,report.project))return null;
  try{
    return parseReport({eventId:'tg-group:'+source.chatId+':'+message.message_id,...report});
  }catch{return null;}
}
