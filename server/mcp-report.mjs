import {readFile} from 'node:fs/promises';
import {createInterface} from 'node:readline';
import {openStore} from './store.mjs';
import {validateProjects,ingestReport} from './transport.mjs';
import {parseReport} from './core.mjs';

const versions=['2025-11-25','2025-06-18','2025-03-26','2024-11-05'];
const fields=['eventId','project','packageId','role','status','summary','nextStep'];
export const reportTool={
  name:'report_status',
  description:'Record a factual project work status in the private AgentMason inventory. This does not execute commands, send messages, or authorize continuation. Use only non-sensitive summaries; no credentials or private conversation contents. Reuse the same eventId when retrying the same report.',
  inputSchema:{type:'object',additionalProperties:false,required:fields,properties:{
    eventId:{type:'string',pattern:'^[A-Za-z0-9._:-]{1,128}$'},
    project:{type:'string',pattern:'^[A-Za-z][A-Za-z0-9_-]{0,63}$'},
    packageId:{type:'string',pattern:'^[A-Z]+-[0-9]+$'},
    role:{type:'string',pattern:'^A[0-9]+$'},
    status:{type:'string',enum:['Waiting for Continue','Working','Decision required','Blocked','Completed']},
    summary:{type:'string',maxLength:2000},
    nextStep:{type:'string',maxLength:2000}
  }},
  annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true,openWorldHint:false}
};

export function createReportSession(store,config){
  let initialized=false,ready=false;
  const result=(id,value)=>({jsonrpc:'2.0',id,result:value});
  const error=(id,code,message)=>({jsonrpc:'2.0',id,error:{code,message}});
  const toolResult=(value,isError=false)=>({content:[{type:'text',text:JSON.stringify(value)}],...(isError?{isError:true}:{})});
  return async request=>{
    const id=request?.id;
    if(!request||request.jsonrpc!=='2.0'||typeof request.method!=='string')return error(null,-32600,'Invalid request');
    if(id===undefined){
      if(initialized&&request.method==='notifications/initialized')ready=true;
      return null;
    }
    if(typeof id!=='string'&&!Number.isSafeInteger(id))return error(null,-32600,'Invalid request ID');
    if(request.method==='initialize'){
      const offered=request.params?.protocolVersion;
      if(initialized||typeof offered!=='string')return error(id,-32602,'Invalid initialization');
      initialized=true;
      return result(id,{protocolVersion:versions.includes(offered)?offered:versions[0],capabilities:{tools:{}},serverInfo:{name:'agentmason-report',version:'0.1.0'}});
    }
    if(request.method==='ping')return result(id,{});
    if(!ready)return error(id,-32002,'Server not initialized');
    if(request.method==='tools/list')return result(id,{tools:[reportTool]});
    if(request.method!=='tools/call')return error(id,-32601,'Method not found');
    if(request.params?.name!==reportTool.name)return error(id,-32602,'Unknown tool');
    let report;
    try{
      const args=request.params.arguments;
      if(!args||Object.keys(args).some(k=>!fields.includes(k)))throw new Error('Invalid arguments');
      report=parseReport(args);
      if(!Object.hasOwn(config.projects,report.project))throw new Error('Unknown project');
    }catch{return result(id,toolResult({status:'rejected',reason:'Invalid report or unknown project'},true));}
    try{
      const outcome=await ingestReport(store,report,new Date().toISOString(),config);
      return result(id,toolResult({status:outcome.duplicate?'duplicate':'recorded',eventId:report.eventId}));
    }catch(e){
      return result(id,toolResult({status:'rejected',reason:e.message==='Conflicting event ID'?'Conflicting event ID':'Inventory write failed'},true));
    }
  };
}

async function main(){
  const [configPath,statePath,...extra]=process.argv.slice(2);
  if(!configPath||!statePath||extra.length)throw new Error('Configuration and state paths required');
  const config=JSON.parse(await readFile(configPath,'utf8'));
  validateProjects(config?.projects);
  const store=await openStore(statePath);
  const dispatch=createReportSession(store,config);
  const input=createInterface({input:process.stdin,crlfDelay:Infinity});
  for await(const line of input){
    if(!line.trim())continue;
    let request;
    try{request=JSON.parse(line);}catch{
      process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:null,error:{code:-32700,message:'Parse error'}})+'\n');
      continue;
    }
    const response=await dispatch(request);
    if(response)process.stdout.write(JSON.stringify(response)+'\n');
  }
}
main().catch(()=>{console.error('AgentMason report adapter failed; check private configuration and state.');process.exitCode=1;});
