import {encryptBackup,decryptBackup} from './encrypted-backup.js';
import {validateCloudConfiguration} from './cloud-configuration.js';

const FORMAT='agentmason.sync-revision';
const VERSION=1;
const nonempty=x=>typeof x==='string'&&x.trim().length>0;
export async function makeSyncRevision({accountId,id,parent=null,payload},password){
  if(!nonempty(accountId)||!nonempty(id)||(parent!==null&&!nonempty(parent))||id===parent)throw Error('Invalid sync revision identity');
  return encryptBackup({format:FORMAT,version:VERSION,accountId,id,parent,payload:validateCloudConfiguration(payload)},password);
}
export async function readSyncRevision(envelope,password,accountId){
  const raw=await decryptBackup(envelope,password);
  if(raw?.format!==FORMAT||raw.version!==VERSION||raw.accountId!==accountId||!nonempty(accountId)||
     !nonempty(raw.id)||(raw.parent!==null&&!nonempty(raw.parent))||raw.id===raw.parent)throw Error('Invalid sync revision');
  return {id:raw.id,parent:raw.parent,payload:validateCloudConfiguration(raw.payload)};
}

// Every revision is immutable. A simultaneous append creates two heads rather
// than overwriting either writer. Do not select a winner by timestamp.
export function inspectSyncJournal(revisions){
  const nodes=new Map();
  for(const entry of revisions){
    if(!nonempty(entry.id)||nodes.has(entry.id))return {status:'invalid-journal'};
    nodes.set(entry.id,entry);
  }
  const parents=new Set(),verified=new Set();
  // Visit each ancestry edge once, even for long, unordered histories.
  // Keep the current path separate so disconnected cycles cannot pass.
  for(const entry of nodes.values()){
    if(verified.has(entry.id))continue;
    const path=new Set();
    let cursor=entry;
    while(!verified.has(cursor.id)){
      if(path.has(cursor.id))return {status:'invalid-journal'};
      path.add(cursor.id);
      if(cursor.parent===null)break;
      if(!nodes.has(cursor.parent))return {status:'invalid-journal'};
      parents.add(cursor.parent);
      cursor=nodes.get(cursor.parent);
    }
    for(const id of path)verified.add(id);
  }
  const heads=[...nodes.values()].filter(x=>!parents.has(x.id));
  if(heads.length>1)return {status:'fork',heads:heads.map(x=>x.id).sort()};
  return {status:'ready',head:heads[0]??null};
}
