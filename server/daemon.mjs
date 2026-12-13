import {lstat,readFile,unlink,writeFile} from 'node:fs/promises';
import {realpathSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {openStore} from './store.mjs';
import {validateConfig} from './transport.mjs';
import {createQueueReader} from './github.mjs';
import {createTelegramClient,pollOnce} from './telegram.mjs';
import {createBrowserAdapter} from './browser.mjs';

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

const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));

export async function runPollLoop(poll,{isStopping=()=>false,retryMs=5000,delay=sleep,onFailure=()=>{}}={}){
  while(!isStopping()){
    try{await poll();}
    catch(error){
      onFailure(error instanceof Error?error.name:'UnknownError');
      if(!isStopping())await delay(retryMs);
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
  let stopping=false;
  const stop=()=>{stopping=true;};
  process.once('SIGTERM',stop);
  process.once('SIGINT',stop);
  try{
    const client=createTelegramClient(token);
    const adapters={readQueue:createQueueReader({token:env.AM_GITHUB_READ_TOKEN}),browser:createBrowserAdapter(config.browser)};
    await runPollLoop(()=>pollOnce(client,store,config,adapters),{
      isStopping:()=>stopping,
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
