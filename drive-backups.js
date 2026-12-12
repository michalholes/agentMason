// Manual encrypted snapshots, independent of automatic synchronization.
// The caller supplies an explicitly authorized Drive transport for this account.
import {isEncryptedBackup} from './encrypted-backup.js';
const API='https://www.googleapis.com/drive/v3/files';
const UPLOAD='https://www.googleapis.com/upload/drive/v3/files';
const MANUAL_KIND='agentmason-manual-v1',SYNC_KIND='agentmason-sync-v1';
const fields='id,name,createdTime,appProperties';
function validateEnvelope(envelope){
  if(!isEncryptedBackup(envelope)||envelope.version!==1||envelope.cipher!=='AES-256-GCM'||typeof envelope.ciphertext!=='string')throw Error('Expected encrypted backup');
  return envelope;
}
async function json(response){
  if(!response.ok)throw Error('Drive request failed: HTTP '+response.status);
  return response.json();
}
function encryptedDriveFiles(authorizedFetch,KIND,namePrefix){
  async function list(includeVersion=false){
    const items=[],seenPages=new Set();let pageToken;
    const listedFields=includeVersion?fields+',version':fields;
    do{
      const query=new URLSearchParams({spaces:'appDataFolder',q:"trashed = false and appProperties has { key='kind' and value='"+KIND+"' }",fields:'nextPageToken,incompleteSearch,files('+listedFields+')',pageSize:'100',orderBy:'createdTime desc'});
      if(pageToken){
        if(seenPages.has(pageToken))throw Error('Repeated Drive backup page token');
        seenPages.add(pageToken);query.set('pageToken',pageToken);
      }
      const data=await json(await authorizedFetch(API+'?'+query,{method:'GET'}));
      if(data.incompleteSearch===true||!Array.isArray(data.files))throw Error('Incomplete Drive backup listing');
      items.push(...(data.files||[]).filter(f=>f.appProperties?.kind===KIND&&typeof f.id==='string').map(f=>({id:f.id,name:f.name,createdTime:f.createdTime,...(includeVersion?{version:f.version}: {})})));
      pageToken=data.nextPageToken;
    }while(pageToken);
    return items;
  }
  async function exportBackup(envelope){
    validateEnvelope(envelope);
    const boundary='agentmason-'+crypto.randomUUID();
    const metadata={name:namePrefix+' '+new Date().toISOString()+'.json',parents:['appDataFolder'],mimeType:'application/json',appProperties:{kind:KIND}};
    const body=['--'+boundary,'Content-Type: application/json; charset=UTF-8','',JSON.stringify(metadata),'--'+boundary,'Content-Type: application/json','',JSON.stringify(envelope),'--'+boundary+'--',''].join('\r\n');
    return json(await authorizedFetch(UPLOAD+'?uploadType=multipart&fields='+encodeURIComponent(fields),{method:'POST',headers:{'Content-Type':'multipart/related; boundary='+boundary},body}));
  }
  async function readListed(id){
    return validateEnvelope(await json(await authorizedFetch(API+'/'+encodeURIComponent(id)+'?alt=media',{method:'GET'})));
  }
  async function importBackup(id){
    if(!(await list()).some(f=>f.id===id))throw Error('Backup not found in application storage');
    return readListed(id);
  }
  async function readAll({cache}={}){
    // Re-list every time to detect additions, removals and changed versions.
    // The caller supplies a cache scoped to one synchronization execution.
    // Without a reliable Drive version, always download again.
    const entries=await list(true),out=[];
    for(const entry of entries){
      const version=typeof entry.version==='string'&&/^[0-9]+$/.test(entry.version)?entry.version:null;
      const previous=version!==null?cache?.get(entry.id):null;
      if(previous&&previous.version===version){out.push(structuredClone(previous.envelope));continue;}
      const envelope=await readListed(entry.id);
      if(cache){
        if(version!==null)cache.set(entry.id,{version,envelope:structuredClone(envelope)});
        else cache.delete(entry.id);
      }
      out.push(envelope);
    }
    if(cache){
      const present=new Set(entries.map(entry=>entry.id));
      for(const id of cache.keys())if(!present.has(id))cache.delete(id);
    }
    return out;
  }
  return {list,exportBackup,importBackup,readAll};
}

export function manualDriveBackups(authorizedFetch){
  return encryptedDriveFiles(authorizedFetch,MANUAL_KIND,'AgentMason backup');
}

// A separate application-data namespace for immutable sync revisions.
// Read every listed revision; a failed/partial read cannot be treated as an
// empty journal. Manual snapshots are never included in the sync graph.
export function driveSyncJournal(authorizedFetch){
  const files=encryptedDriveFiles(authorizedFetch,SYNC_KIND,'AgentMason sync revision');
  return {
    readJournal:options=>files.readAll(options),
    appendRevision:envelope=>files.exportBackup(envelope)
  };
}
