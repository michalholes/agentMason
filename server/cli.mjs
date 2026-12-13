import {readFile} from 'node:fs/promises';
import {realpathSync} from 'node:fs';
import {createInterface} from 'node:readline';
import {pathToFileURL} from 'node:url';
import {openStore} from './store.mjs';
import {validateConfig,ingestReport,inventory} from './transport.mjs';
import {createQueueReader} from './github.mjs';
import {createTelegramClient,pollOnce} from './telegram.mjs';
import {createBrowserAdapter} from './browser.mjs';
import {recordIdentity,localIdentity} from './identity.mjs';
import {runUnattendedPass} from './unattended.mjs';

export async function main(args=process.argv.slice(2),env=process.env,output=console.log){
  const [configPath,statePath,action,...extra]=args;
  if(!configPath||!statePath||!['status','decisions','ingest','poll','attest','identity','unattended'].includes(action)||extra.length!==({attest:2,identity:1}[action]??0))
    throw new Error('Usage: node server/cli.mjs CONFIG STATE status|decisions|ingest|poll|attest KEY ID|identity KEY|unattended');
  const config=validateConfig(JSON.parse(await readFile(configPath,'utf8')));
  const store=await openStore(statePath);
  if(action==='attest'){
    await recordIdentity(store,extra[0],{stableId:extra[1],verifiedAt:new Date().toISOString(),supervisorVerified:true});
    output(JSON.stringify({status:'owner-attested'}));
  } else if(action==='identity'){
    output(JSON.stringify(localIdentity(store.snapshot(),extra[0])));
  } else if(action==='status'){
    const agents=await inventory(store,config,createQueueReader({token:env.AM_GITHUB_READ_TOKEN}));
    output(JSON.stringify(agents));
  } else if(action==='decisions'){
    output(JSON.stringify(Object.values(store.snapshot().decisions)));
  } else if(action==='poll'){
    await pollOnce(createTelegramClient(env.AM_TELEGRAM_BOT_TOKEN),store,config,{readQueue:createQueueReader({token:env.AM_GITHUB_READ_TOKEN}),browser:createBrowserAdapter(config.browser)});
    output(JSON.stringify({status:'poll completed'}));
  } else if(action==='unattended'){
    const adapters={readQueue:createQueueReader({token:env.AM_GITHUB_READ_TOKEN}),browser:createBrowserAdapter(config.browser)};
    const result=await runUnattendedPass(store,config,adapters);
    output(JSON.stringify(result));
  } else {
    // Trusted local stdin only. Run one inventory writer at a time.
    const input=createInterface({input:process.stdin,crlfDelay:Infinity});
    for await(const line of input){
      if(!line.trim())continue;
      try{
        const result=await ingestReport(store,JSON.parse(line),new Date().toISOString(),config);
        output(JSON.stringify({status:'accepted',...result}));
      }catch{output(JSON.stringify({status:'rejected'}));}
    }
  }
}
if(process.argv[1] && import.meta.url===pathToFileURL(realpathSync(process.argv[1])).href){
  main().catch(()=>{console.error('AgentMason local command failed; check configuration and state.');process.exitCode=1;});
}
