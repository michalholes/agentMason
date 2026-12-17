// Supervised Playwright browser adapter. The helper performs exactly one
// user-directed action per request and reports availability honestly; this
// module never turns an unavailable session into a success and never passes
// Telegram or GitHub credentials to the child process.
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {unavailableBrowser} from './assessment.mjs';

const DEFAULT_HELPER=fileURLToPath(new URL('./chatgpt_browser.py',import.meta.url));
const STATUS_PATTERN=/^(available|opened|sent|discovered|ambiguous|unavailable|not-found|failed|refused)$/;
const SAFE_FIELDS=['reason','detail','evidence','signedIn','url','stableId'];
const PASSTHROUGH_ENV=['PATH','HOME','LANG','LC_ALL','TMPDIR','DISPLAY','XAUTHORITY'];

function childEnv(config){  const env={};
  for(const name of PASSTHROUGH_ENV){
    const value=process.env[name];
    if(typeof value==='string'&&value)env[name]=value;
  }
  if(typeof config.pythonPath==='string'&&config.pythonPath)env.PYTHONPATH=config.pythonPath;
  if(typeof config.display==='string'&&config.display)env.DISPLAY=config.display;
  if(typeof config.xauthority==='string'&&config.xauthority)env.XAUTHORITY=config.xauthority;
  return env;
}

function callHelper(payload,spawnOptions){
  return new Promise(resolve=>{
    let settled=false;
    const finish=value=>{if(!settled){settled=true;clearTimeout(timer);resolve(value);}};
    let child;
    try{
      child=spawn(spawnOptions.python,[spawnOptions.helperPath],
        {stdio:['pipe','pipe','pipe'],env:spawnOptions.env,detached:true});
    }catch{
      finish({status:'unavailable',reason:'browser-helper-unavailable'});
      return;
    }
    const timer=setTimeout(()=>{
      // Kill the whole process group: a lone SIGKILL on the helper can leave
      // the browser it launched holding the profile lock as an orphan.
      try{process.kill(-child.pid,'SIGKILL');}catch{
        try{child.kill('SIGKILL');}catch{}
      }
      finish({status:'failed',reason:'timeout'});
    },spawnOptions.timeoutMs);
    let stdout='';
    let stderr='';
    child.stdout.on('data',chunk=>{if(stdout.length<8192)stdout+=chunk;});
    child.stderr.on('data',chunk=>{if(stderr.length<1024)stderr+=chunk;});
    child.on('error',()=>finish({status:'unavailable',reason:'browser-helper-unavailable'}));
    child.on('close',code=>{
      const lines=stdout.split('\n').map(line=>line.trim()).filter(Boolean);
      let parsed=null;
      try{parsed=lines.length?JSON.parse(lines[lines.length-1]):null;}catch{}
      if(parsed&&typeof parsed==='object'&&STATUS_PATTERN.test(String(parsed.status))){
        const result={status:parsed.status};
        for(const field of SAFE_FIELDS){
          if(typeof parsed[field]==='string'&&parsed[field])result[field]=parsed[field].slice(0,200);
          else if(typeof parsed[field]==='boolean')result[field]=parsed[field];
        }
        finish(result);
        return;
      }
      const failure={status:'failed',reason:code===0?'malformed-helper-response':'helper-exited'};
      if(stderr.trim())failure.detail=`helper-exit-${code}`;
      finish(failure);
    });
    child.stdin.on('error',()=>{});
    child.stdin.end(JSON.stringify(payload));
  });
}

// config is the private `browser` section of the AM-020 config file.
// Anything except an explicit enabled session keeps the unavailable adapter.
export function createBrowserAdapter(config){
  const settings=config&&typeof config==='object'?config:{};
  if(settings.enabled!==true||typeof settings.profilePath!=='string'||!settings.profilePath.startsWith('/'))
    return unavailableBrowser;
  const spawnOptions={
    python:typeof settings.python==='string'&&settings.python?settings.python:'python3',
    helperPath:typeof settings.helperPath==='string'&&settings.helperPath?settings.helperPath:DEFAULT_HELPER,
    timeoutMs:(Number.isFinite(settings.timeoutMs)?settings.timeoutMs:120000)+
      (Number.isFinite(settings.graceMs)?settings.graceMs:30000),
    env:childEnv(settings)
  };
  const payload={
    profile:settings.profilePath,
    executable:typeof settings.executable==='string'&&settings.executable?settings.executable:undefined,
    headless:settings.headless===true,
    timeoutMs:Number.isFinite(settings.timeoutMs)?settings.timeoutMs:120000,
    challengeWaitMs:Number.isFinite(settings.challengeWaitMs)?settings.challengeWaitMs:120000
  };
  const call=(action,extra)=>callHelper({action,...payload,...extra},spawnOptions);
  const missing={status:'unavailable',reason:'conversation-identity-unverified'};
  return {
    check:()=>call('check'),
    open:(key,stableId)=>stableId?call('open',{stableId}):Promise.resolve({...missing}),
    // Discovery resolves the conversation from the agent key only; it returns
    // an identifier solely for a unique match and never a candidate list.
    discover:(query)=>typeof query==='string'&&query.trim()
      ?call('discover',{query:query.trim()})
      :Promise.resolve({status:'failed',reason:'invalid-query'}),
    submit:(key,stableId,text)=>
      stableId&&typeof text==='string'&&text.trim()?call('continue',{stableId,text}):Promise.resolve({...missing})
  };
}
