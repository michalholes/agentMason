import {lstat,readFile,unlink,writeFile} from 'node:fs/promises';
import {realpathSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {setTimeout as wait} from 'node:timers/promises';
import {openStore} from './store.mjs';
import {validateConfig} from './transport.mjs';
import {createQueueReader} from './github.mjs';
import {createTelegramClient,pollOnce} from './telegram.mjs';
import {unavailableBrowser} from './assessment.mjs';

const TOKEN_PATTERN=/^[0-9]{6,12}:[A-Za-z0-9_-]{20,128}$/;

export async function readTelegramTokenFile(path){
  let info;
  try{info=await lstat(path);}catch{throw new Error('Telegram credential file unavailable');}
  if(!info.isFile() || info.uid!==process.getuid() || (info.mode&0o777)!==0o600)
    throw new Error('Telegram credential file permissions are unsafe');
  let token;
  try{token=(await readFile(path,'utf8')).trim();}catch{throw new Error('Telegram credential file unavailable');}
  if(!TOKEN_PATTERN.test(token))throw new Error('Telegram credential is invalid');
  return token;
}

const sleep=(ms,signal)=>wait(ms,undefined,{signal});

export async function runPollLoop(poll,{signal,isStopping=()=>false,retryMs=5000,delay=sleep,onFailure=()=>{}}={}){
  const stopped=()=>signal?.aborted||isStopping();
  while(!stopped()){
    try{await poll();}
    catch(error){
      if(stopped())break;
      onFailure(error instanceof Error?error.name:'UnknownError');
      try{await delay(retryMs,signal);}
      catch(error){if(!stopped())throw error;}
    }
  }
}

async function removeOwnPidFile(path){
  if(!path)return;
  try{
    if((await readFile(path,'utf8')).trim()===String(process.pid))await unlink(path);
  }catch{}
}

export async function main(args=process.argv.slice(2),env=process.env){
  const [configPath,statePath,...extra]=args;
  if(!configPath || !statePath || extra.length)throw new Error('Usage: node server/daemon.mjs CONFIG STATE');
  const tokenFile=env.AM_TELEGRAM_BOT_TOKEN_FILE;
  if(!tokenFile)throw new Error('Telegram token file is required');
  const token=await readTelegramTokenFile(tokenFile);
  const config=validateConfig(JSON.parse(await readFile(configPath,'utf8')));
  const store=await openStore(statePath);
  const pidFile=env.AM_TELEGRAM_BOT_PID_FILE;
  if(pidFile)await writeFile(pidFile,String(process.pid)+'\n',{mode:0o600});
  const shutdown=new AbortController();
  const stop=()=>shutdown.abort();
  process.once('SIGTERM',stop);
  process.once('SIGINT',stop);
  try{
    const client=createTelegramClient(token,{signal:shutdown.signal});
    const adapters={readQueue:createQueueReader({token:env.AM_GITHUB_READ_TOKEN,signal:shutdown.signal}),browser:unavailableBrowser};
    await runPollLoop(()=>pollOnce(client,store,config,adapters,{signal:shutdown.signal}),{
      signal:shutdown.signal,
      onFailure:name=>console.error(`Telegram poll failed (${name}); retrying.`)
    });
  }finally{
    process.removeListener('SIGTERM',stop);
    process.removeListener('SIGINT',stop);
    await removeOwnPidFile(pidFile);
  }
}

if(process.argv[1] && import.meta.url===pathToFileURL(realpathSync(process.argv[1])).href){
  main().catch(()=>{
    console.error('AgentMason Telegram receiver startup failed; check private config and token file.');
    process.exitCode=1;
  });
}
