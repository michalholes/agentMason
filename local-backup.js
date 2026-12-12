import {encryptBackup,decryptBackup} from './encrypted-backup.js';
import {exportConfiguration,validateConfiguration,previewConfiguration,applyConfiguration} from './portability.js';

// The ordinary JSON format stays credential-free. The optional GitHub field is
// accepted only inside an authenticated encrypted envelope.
export async function createLocalBackup(state,password,includeToken=false){
  const payload={configuration:exportConfiguration(state)};
  if(includeToken===true&&typeof state.token==='string'&&state.token)payload.githubToken=state.token;
  return encryptBackup(payload,password);
}
export async function readLocalBackup(envelope,password){
  return validateLocalBackupPayload(await decryptBackup(envelope,password));
}
export function validateLocalBackupPayload(payload){
  if(!payload||typeof payload!=='object'||Array.isArray(payload))throw Error('Invalid backup payload');
  const configuration=validateConfiguration(payload.configuration);
  if(Object.hasOwn(payload,'githubToken')&&(typeof payload.githubToken!=='string'||!payload.githubToken.trim()))throw Error('Invalid backup credential');
  return {configuration,...(Object.hasOwn(payload,'githubToken')?{githubToken:payload.githubToken}:{})};
}
export function previewLocalBackup(payload,state){
  const {changes,revision}=previewConfiguration(payload.configuration,state);
  const includesToken=Object.hasOwn(payload,'githubToken');
  return {changes:{...changes,credential:includesToken?(payload.githubToken===state.token?'unchanged':state.token?'replace':'add'):'excluded'},revision};
}
export function applyLocalBackup(payload,state,revision,restoreToken=false){
  const next=applyConfiguration(payload.configuration,state,revision);
  if(restoreToken===true&&Object.hasOwn(payload,'githubToken'))next.token=payload.githubToken;
  return next;
}
