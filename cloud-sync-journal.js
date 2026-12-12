import {encryptBackup,decryptBackup} from './encrypted-backup.js';
import {validateCloudConfiguration} from './cloud-configuration.js';

const FORMAT='agentmason.sync-revision';
const nonempty=x=>typeof x==='string'&&x.trim().length>0;
const validParent=(id,parent)=>parent===null||(nonempty(parent)&&parent!==id);
const validParents=(id,parents)=>Array.isArray(parents)&&parents.length>=2&&
  parents.every(p=>nonempty(p)&&p!==id)&&new Set(parents).size===parents.length;

// Ordinary revisions keep the original v1 representation. A merge revision
// explicitly references every resolved head; old records remain readable.
export async function makeSyncRevision({accountId,id,parent=null,parents,payload},password){
  if(!nonempty(accountId)||!nonempty(id)||!validParent(id,parent)||
    (parents!==undefined&&(parent!==null||!validParents(id,parents))))throw Error('Invalid sync revision identity');
  const ancestry=parents===undefined?{version:1,parent}:{version:2,parents:[...parents].sort()};
  return encryptBackup({format:FORMAT,...ancestry,accountId,id,payload:validateCloudConfiguration(payload)},password);
}
export async function readSyncRevision(envelope,password,accountId){
  const raw=await decryptBackup(envelope,password);
  if(raw?.format!==FORMAT||raw.accountId!==accountId||!nonempty(accountId)||!nonempty(raw.id))throw Error('Invalid sync revision');
  let ancestry;
  if(raw.version===1&&!Object.hasOwn(raw,'parents')&&validParent(raw.id,raw.parent))ancestry={parent:raw.parent};
  else if(raw.version===2&&!Object.hasOwn(raw,'parent')&&validParents(raw.id,raw.parents))ancestry={parents:[...raw.parents].sort()};
  else throw Error('Invalid sync revision');
  return {id:raw.id,...ancestry,payload:validateCloudConfiguration(raw.payload)};
}
function ancestryOf(entry){
  if(Object.hasOwn(entry,'parents'))return !Object.hasOwn(entry,'parent')&&validParents(entry.id,entry.parents)?entry.parents:null;
  return validParent(entry.id,entry.parent)?(entry.parent===null?[]:[entry.parent]):null;
}

// Immutable DAG: a merge references all reviewed heads, never deletes or
// replaces their records. Topological validation visits each edge once.
export function inspectSyncJournal(revisions){
  const nodes=new Map(),children=new Map(),remaining=new Map(),roots=[];
  for(const entry of revisions){
    if(!entry||!nonempty(entry.id)||nodes.has(entry.id))return {status:'invalid-journal'};
    nodes.set(entry.id,entry);children.set(entry.id,[]);
  }
  for(const entry of nodes.values()){
    const parents=ancestryOf(entry);
    if(!parents)return {status:'invalid-journal'};
    remaining.set(entry.id,parents.length);
    if(!parents.length)roots.push(entry.id);
    for(const parent of parents){
      if(!nodes.has(parent))return {status:'invalid-journal'};
      children.get(parent).push(entry.id);
    }
  }
  for(let i=0;i<roots.length;i++){
    for(const child of children.get(roots[i])){
      const count=remaining.get(child)-1;
      remaining.set(child,count);
      if(!count)roots.push(child);
    }
  }
  if(roots.length!==nodes.size)return {status:'invalid-journal'};
  const heads=[...nodes.values()].filter(x=>!children.get(x.id).length);
  if(heads.length>1)return {status:'fork',heads:heads.map(x=>x.id).sort()};
  return {status:'ready',head:heads[0]??null};
}
