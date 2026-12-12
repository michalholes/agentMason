import {openSyncBase,sealSyncBase} from './cloud-sync-base.js';
import {makeSyncRevision,readSyncRevision,inspectSyncJournal} from './cloud-sync-journal.js';
import {planCloudPayloadSync} from './cloud-payload-sync.js';
import {validateCloudConfiguration,describeCloudConfiguration} from './cloud-configuration.js';
import {createSyncReview} from './cloud-sync-review.js';
import {planForkMerge} from './cloud-fork-merge.js';

const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const orderedRecords=journal=>[...journal.records].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);

// The journal adapter must list all revisions and append new immutable records;
// it must never replace a file. commitLocal must compare the exact expected
// local projection and old base, then apply the local payload and persist the
// encrypted common base together in one local transaction.
// This runner does not own timers, authorization or credential persistence.
export function createCloudSyncRunner({accountId,readJournal,appendRevision,readLocal,readBase,prepareLocal,commitLocal}){
  let queue=Promise.resolve();
  const review=createSyncReview();
  async function journal(password,downloads,decoded){
    const envelopes=await readJournal({cache:downloads});
    const records=[];
    // Limit parallel PBKDF2 work. Reuse only identical encrypted envelopes
    // within this execution, never across passwords or account sessions.
    for(let i=0;i<envelopes.length;i+=4){
      const batch=envelopes.slice(i,i+4).map(envelope=>{
        const key=JSON.stringify(envelope);
        if(!decoded.has(key))decoded.set(key,readSyncRevision(envelope,password,accountId));
        return decoded.get(key);
      });
      records.push(...await Promise.all(batch));
    }
    return {...inspectSyncJournal(records),records};
  }
  async function execute({enabled,password,initialChoice,choices,forkChoices,ticket}){
    if(enabled!==true){review.cancel();return {status:'disabled'};}
    const local=validateCloudConfiguration(await readLocal());
    const previousBase=await readBase();
    const base=previousBase?await openSyncBase(previousBase,password,accountId):null;
    const downloads=new Map(),decoded=new Map();
    const before=await journal(password,downloads,decoded);
    const fork=before.status==='fork';
    if(before.status!=='ready'&&!fork){review.cancel();return {status:before.status};}
    if(base&&!before.records.some(x=>x.id===base.revision)){review.cancel();return {status:'base-revision-missing'};}
    const snapshot={local,previousBase,...(fork?{heads:before.heads,records:orderedRecords(before)}:{head:before.head})};
    const accepted=review.decisions(snapshot,{ticket,initialChoice,choices,forkChoices});
    if(!accepted)return {status:'review-expired'};
    let remote=before.head?.payload??null;
    if(fork){
      const merge=planForkMerge(before.records,accepted.forkChoices);
      if(merge.status!=='ready'){
        const result={status:merge.status,heads:before.heads,...(merge.conflicts?{conflicts:merge.conflicts}:{})};
        if(merge.status==='fork-conflict')result.ticket=review.issue(snapshot,merge,accepted);
        return result;
      }
      remote=merge.payload;
    }
    const plan=planCloudPayloadSync({enabled:true,base:base?.payload??null,local,remote,...accepted});
    if(plan.status!=='ready'){
      const result={status:plan.status,...(plan.conflicts?{conflicts:plan.conflicts}:{})};
      if(plan.status==='initial-conflict'||plan.status==='conflict'){
        result.ticket=review.issue(snapshot,plan,accepted);
        if(plan.status==='initial-conflict')result.summary={local:describeCloudConfiguration(local),remote:describeCloudConfiguration(remote)};
      }
      return result;
    }
    if(!same(local,validateCloudConfiguration(await readLocal()))||!same(previousBase,await readBase()))return {status:'local-changed'};
    // Verify that the resolved plan can actually be represented locally before
    // publishing a remote revision. The commit adapter rechecks after I/O.
    if(prepareLocal)await prepareLocal({expectedLocal:local,expectedBase:previousBase,localPayload:plan.localPayload});
    let revision=before.head?.id??null;
    // Re-read before an append. A race after this read can create a fork, but
    // cannot destroy another writer's immutable record.
    const latest=await journal(password,downloads,decoded);
    if(fork){
      if(latest.status!=='fork'||!same(orderedRecords(latest),snapshot.records))return {status:'remote-changed'};
    }else{
      if(latest.status!=='ready')return {status:latest.status,...(latest.heads?{heads:latest.heads}:{})};
      if(!same(latest.head,before.head))return {status:'remote-changed'};
    }
    if(fork||plan.upload){
      const id=crypto.randomUUID();
      await appendRevision(await makeSyncRevision({accountId,id,...(fork?{parents:before.heads}:{parent:revision}),payload:plan.remotePayload},password));
      revision=id;
    }
    const after=await journal(password,downloads,decoded);
    if(after.status!=='ready')return {status:after.status,...(after.heads?{heads:after.heads}:{})};
    if(after.head?.id!==revision||!same(after.head?.payload,plan.remotePayload))return {status:'remote-changed'};
    const encryptedBase=await sealSyncBase({accountId,revision,payload:plan.commonBase},password);
    await commitLocal({expectedLocal:local,expectedBase:previousBase,localPayload:plan.localPayload,encryptedBase});
    return {status:'synchronized',revision,uploaded:fork||plan.upload,applied:plan.applyLocal};
  }
  return {cancelReview:()=>review.cancel(),run(options){const task=queue.then(()=>execute(options));queue=task.catch(()=>{});return task;}};
}
