// Live AM-020 browser verification driver. Runs the real owner-command path
// (parseOwnerUpdate -> inventory -> browser adapter -> Playwright helper)
// against the private config/state, using a synthetic Telegram envelope
// because only the transport layer is simulated; the browser actions,
// GitHub queue read and ChatGPT session are live.
import {readFile} from 'node:fs/promises';
import {openStore} from './server/store.mjs';
import {validateConfig,handleOwnerUpdate} from './server/transport.mjs';
import {createQueueReader} from './server/github.mjs';
import {createBrowserAdapter} from './server/browser.mjs';

const [configPath,statePath,...rest]=process.argv.slice(2);
const target=rest.find(a=>a.startsWith('target='))?.slice(7)??'AgentMason/AM-020/A08';
const actions=rest.filter(a=>!a.startsWith('target='));
if(!configPath||!statePath||!actions.length)
  throw new Error('Usage: node live_verify.mjs CONFIG STATE check|open|continue [target=PROJECT/ID/Axx]');

const config=validateConfig(JSON.parse(await readFile(configPath,'utf8')));
const store=await openStore(statePath);
const adapters={
  readQueue:createQueueReader({token:process.env.AM_GITHUB_READ_TOKEN}),
  browser:createBrowserAdapter(config.browser)
};

// IDs at or below the confirmed poller offset: Telegram never redelivers
// those, and already-recorded command IDs are skipped, so a synthetic
// command can never collide with a real owner command.
const snapshot=store.snapshot();
const used=new Set(Object.keys(snapshot.commands));
let updateId=(Number.isSafeInteger(snapshot.telegramOffset)?snapshot.telegramOffset:1)-1;
const nextId=()=>{
  while(used.has('telegram:'+updateId))updateId-=1;
  if(updateId<1)throw new Error('No free synthetic command id');
  used.add('telegram:'+updateId);
  return updateId--;
};
for(const action of actions){
  const text=action==='check'||action==='decisions'||action==='status'
    ? '/'+action
    : '/'+action+' '+target;
  const id=nextId();
  const update={update_id:id,message:{
    chat:{type:'private',id:Number(config.owner.chatId)},
    from:{id:Number(config.owner.userId),is_bot:false},
    text}};
  const started=Date.now();
  const outcome=await handleOwnerUpdate(store,update,config,adapters);
  console.log(JSON.stringify({command:text,status:outcome.status,
    reason:outcome.reason??null,evidence:outcome.evidence??null,
    stableId:outcome.stableId??null,url:outcome.url??null,
    signedIn:outcome.signedIn??null,ms:Date.now()-started}));
}
