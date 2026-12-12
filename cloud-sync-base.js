import {encryptBackup,decryptBackup} from './encrypted-backup.js';
import {validateCloudConfiguration} from './cloud-configuration.js';

const FORMAT='agentmason.sync-base';
const VERSION=1;
function nonempty(value,label){
  if(typeof value!=='string'||!value.trim())throw Error('Invalid '+label);
  return value;
}

// Persist only this encrypted envelope, in a record keyed by the confirmed
// account. A base is usable only with the same account and remote revision.
export async function sealSyncBase({accountId,revision,payload},password){
  return encryptBackup({format:FORMAT,version:VERSION,accountId:nonempty(accountId,'account'),
    revision:nonempty(revision,'revision'),payload:validateCloudConfiguration(payload)},password);
}
export async function openSyncBase(envelope,password,accountId){
  nonempty(accountId,'account');
  const raw=await decryptBackup(envelope,password);
  if(raw?.format!==FORMAT||raw.version!==VERSION||raw.accountId!==accountId)throw Error('Synchronization base belongs to a different account or format');
  return {accountId,revision:nonempty(raw.revision,'revision'),payload:validateCloudConfiguration(raw.payload)};
}
