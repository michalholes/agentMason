import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openStore} from './store.mjs';
import {createQueueReader} from './github.mjs';
import {createTelegramClient,pollOnce} from './telegram.mjs';
import {unavailableBrowser} from './assessment.mjs';

test('GitHub adapter uses GET and main only, handles unavailable queue',async()=>{
  const project={repository:'example/repo',queuePath:'coordination/QUEUE.json'};
  const reader=createQueueReader({fetchImpl:async(url,options)=>{
    assert.equal(url,'https://api.github.com/repos/example/repo/contents/coordination/QUEUE.json?ref=main');
    assert.equal(options.method,'GET');
    assert.equal(options.redirect,'error');
    return {ok:true,json:async()=>({packages:[]})};
  }});
  assert.deepEqual(await reader(project),{packages:[]});
  const failed=createQueueReader({fetchImpl:async()=>({ok:false,status:403})});
  await assert.rejects(failed(project),/403/);
});
test('Telegram adapter does not expose token on transport failure',async()=>{
  const client=createTelegramClient('123:synthetic',{fetchImpl:async()=>{throw new Error('123:synthetic');}});
  await assert.rejects(client.getUpdates(0),{message:'Telegram transport unavailable'});
});
test('owner polling persists offset and does not execute reports or unauthorized commands',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'am-adapters-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const path=join(dir,'inventory.json');
  const store=await openStore(path);
  const config={owner:{userId:'12',chatId:'12'},projects:{}};
  const update=(id,user,text,is_bot=false)=>({update_id:id,message:{chat:{type:'private',id:12},from:{id:user,is_bot},text}});
  const updates=[update(1,13,'/status'),update(2,12,'Waiting for Continue'),update(3,12,'/check'),update(4,12,'/status',true)];
  let replies=0;
  const client={getUpdates:async()=>updates,sendReply:async(chat,text)=>{assert.equal(chat,'12');assert.equal(text,'AgentMason: unavailable');replies++;}};
  const adapters={readQueue:async()=>null,browser:unavailableBrowser};
  await pollOnce(client,store,config,adapters);
  const recovered=await openStore(path);
  assert.equal(recovered.snapshot().telegramOffset,5);
  assert.equal(Object.keys(recovered.snapshot().commands).length,1);
  await pollOnce(client,recovered,config,adapters);
  assert.equal(replies,1);
});
