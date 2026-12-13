import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runPollLoop} from './daemon.mjs';
import {createTelegramClient,pollOnce} from './telegram.mjs';
import {createQueueReader} from './github.mjs';
import {openStore} from './store.mjs';
import {unavailableBrowser} from './assessment.mjs';

const config={owner:{userId:'12',chatId:'12'},reportGroup:{userId:'34',chatId:'-56'},projects:{Example:{repository:'example/repo',queuePath:'coordination/QUEUE.json'}}};
const owner=(id)=>({update_id:id,message:{chat:{type:'private',id:12},from:{id:12,is_bot:false},text:'/status'}});
const group=(id)=>({update_id:id,message:{message_id:id,chat:{type:'group',id:-56},from:{id:34,is_bot:true},text:'Example | EX-001 | A08\nWaiting for Continue\nSummary: Synthetic report\nNext step: Review'}});
const adapters={readQueue:async()=>null,browser:unavailableBrowser};
function deferred(){let resolve;const promise=new Promise(r=>{resolve=r;});return {promise,resolve};}
function untilAbort(signal){return new Promise((resolve,reject)=>{
  if(signal.aborted){reject(signal.reason);return;}
  signal.addEventListener('abort',()=>reject(signal.reason),{once:true});
});}
async function fixture(t){
  const dir=await mkdtemp(join(tmpdir(),'am-shutdown-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const path=join(dir,'state.json');
  return {path,store:await openStore(path)};
}

test('stop aborts pending long poll without advancing its offset', {timeout:3000}, async t=>{
  const {store}=await fixture(t);
  const shutdown=new AbortController(),started=deferred();
  let requests=0,failures=0;
  const client=createTelegramClient('123:synthetic',{signal:shutdown.signal,fetchImpl:async(url,{signal})=>{
    requests++;started.resolve();return untilAbort(signal);
  }});
  const running=runPollLoop(()=>pollOnce(client,store,config,adapters,{signal:shutdown.signal}),{
    signal:shutdown.signal,onFailure:()=>failures++
  });
  await started.promise;shutdown.abort();await running;
  assert.equal(requests,1);
  assert.equal(failures,0);
  assert.equal(store.snapshot().telegramOffset,undefined);
});

test('shutdown during reply stops the batch and resumes pending reports from durable offset', {timeout:3000}, async t=>{
  const {store,path}=await fixture(t);
  const shutdown=new AbortController(),replyStarted=deferred();
  const updates=[owner(1),owner(2),group(3)];
  let replies=0;
  const client=createTelegramClient('123:synthetic',{signal:shutdown.signal,fetchImpl:async(url,options)=>{
    if(url.endsWith('/getUpdates'))return {ok:true,json:async()=>({ok:true,result:updates})};
    replies++;replyStarted.resolve();return untilAbort(options.signal);
  }});
  const running=pollOnce(client,store,config,adapters,{signal:shutdown.signal});
  await replyStarted.promise;shutdown.abort();await running;
  const recovered=await openStore(path);
  const partial=recovered.snapshot();
  assert.equal(replies,1);
  assert.equal(partial.telegramOffset,2);
  assert.equal(partial.commands['telegram:1'].replyStatus,'failed');
  assert.equal(partial.commands['telegram:2'],undefined);
  assert.equal(Object.keys(partial.events).length,0);
  const restart={getUpdates:async offset=>{assert.equal(offset,2);return updates;},sendReply:async()=>{replies++;}};
  await pollOnce(restart,recovered,config,adapters);
  const completed=(await openStore(path)).snapshot();
  assert.equal(completed.telegramOffset,4);
  assert.equal(replies,2);
  assert.equal(Object.keys(completed.events).length,1);
  assert.equal(completed.lastBotReportOutcome.status,'recorded');
});

test('stop during report write completes that record and leaves the next update pending', {timeout:3000}, async t=>{
  const {store,path}=await fixture(t);
  const shutdown=new AbortController();
  let writes=0;
  const wrapped={snapshot:store.snapshot,transact:async fn=>{
    const result=await store.transact(fn);
    if(++writes===1)shutdown.abort();
    return result;
  }};
  await pollOnce({getUpdates:async()=>[group(1),group(2)]},wrapped,config,adapters,{signal:shutdown.signal});
  const recovered=await openStore(path);
  assert.equal(recovered.snapshot().telegramOffset,2);
  assert.equal(Object.keys(recovered.snapshot().events).length,1);
  await pollOnce({getUpdates:async offset=>{assert.equal(offset,2);return [group(1),group(2)];}},recovered,config,adapters);
  assert.equal(recovered.snapshot().telegramOffset,3);
  assert.equal(Object.keys(recovered.snapshot().events).length,2);
});

test('shutdown interrupts retry backoff and read-only queue requests', {timeout:3000}, async()=>{
  const shutdown=new AbortController(),failed=deferred();
  let polls=0;
  const loop=runPollLoop(async()=>{polls++;throw new Error('synthetic');},{
    signal:shutdown.signal,retryMs:60000,onFailure:()=>failed.resolve()
  });
  await failed.promise;shutdown.abort();await loop;assert.equal(polls,1);
  const queueStop=new AbortController(),started=deferred();
  const reader=createQueueReader({signal:queueStop.signal,fetchImpl:async(url,options)=>{
    started.resolve();return untilAbort(options.signal);
  }});
  const request=reader(config.projects.Example);
  const rejected=assert.rejects(request);
  await started.promise;queueStop.abort();await rejected;
});
