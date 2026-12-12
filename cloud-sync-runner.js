import {openSyncBase,sealSyncBase} from './cloud-sync-base.js';
import {makeSyncRevision,readSyncRevision,inspectSyncJournal} from './cloud-sync-journal.js';
import {planCloudPayloadSync} from './cloud-payload-sync.js';
import {validateCloudConfiguration,describeCloudConfiguration} from './cloud-configuration.js';
import {createSyncReview} from './cloud-sync-review.js';

const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);

// The journal adapter must list all revisions and append new immutable records;
// it must never replace a file. commitLocal must compare the exact expected
// local projection and old base, then apply the local payload and persist the
// encrypted common base together in one local transaction.
// This runner does not own timers, authorization or credential persistence.
export function createCloudSyncRunner({accountId,readJournal,appendRevision,readLocal,readBase,prepareLocal,commitLocal}){
  let queue=Promise.resolve();
  const review=createSyncReview();
  async function journal(password){
    const envelopes=await readJournal();
    const records=await Promise.all(envelopes.map(envelope=>readSyncRevision(envelope,password,accountId)));
    return {...inspectSyncJournal(records),records};
  }
  async function execute({enabled,password,initialChoice,choices,ticket}){
    if(enabled!==true){review.cancel();return {status:'disabled'};}
    const local=validateCloudConfiguration(await readLocal());
    const previousBase=await readBase();
    const base=previousBase?await openSyncBase(previousBase,password,accountId):null;
    const before=await journal(password);
    if(before.status!=='ready')return {status:before.status,...(before.heads?{heads:before.heads}:{})};
    if(base&&!before.records.some(x=>x.id===base.revision))return {status:'base-revision-missing'};
    const snapshot={local,previousBase,head:before.head};
    const accepted=review.decisions(snapshot,{ticket,initialChoice,choices});
    if(!accepted)return {status:'review-expired'};
    const plan=planCloudPayloadSync({enabled:true,base:base?.payload??null,local,remote:before.head?.payload??null,...accepted});
    if(plan.status!=='ready'){
      const result={status:plan.status,...(plan.conflicts?{conflicts:plan.conflicts}:{})};
      if(plan.status==='initial-conflict'||plan.status==='conflict'){
        result.ticket=review.issue(snapshot,plan,accepted);
        if(plan.status==='initial-conflict')result.summary={local:describeCloudConfiguration(local),remote:describeCloudConfiguration(before.head.payload)};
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
    const latest=await journal(password);
    if(latest.status!=='ready')return {status:latest.status,...(latest.heads?{heads:latest.heads}:{})};
    if((latest.head?.id??null)!==revision)return {status:'remote-changed'};
    if(plan.upload){
      const id=crypto.randomUUID();
      await appendRevision(await makeSyncRevision({accountId,id,parent:revision,payload:plan.remotePayload},password));
      revision=id;
    }
    const after=await journal(password);
    if(after.status!=='ready')return {status:after.status,...(after.heads?{heads:after.heads}:{})};
    if(after.head?.id!==revision||!same(after.head?.payload,plan.remotePayload))return {status:'remote-changed'};
    const encryptedBase=await sealSyncBase({accountId,revision,payload:plan.commonBase},password);
    await commitLocal({expectedLocal:local,expectedBase:previousBase,localPayload:plan.localPayload,encryptedBase});
    return {status:'synchronized',revision,uploaded:plan.upload,applied:plan.applyLocal};
  }
  return {cancelReview:()=>review.cancel(),run(options){const task=queue.then(()=>execute(options));queue=task.catch(()=>{});return task;}};
}
