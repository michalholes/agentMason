// Explicit dashboard-only Native Messaging. Never schedule a host request.
export const NATIVE_HOST='com.agentmason.updater';
const permission={permissions:['nativeMessaging']};
const SHA=/^[a-f0-9]{40}$/;
const version=v=>typeof v==='string'&&/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:\.(0|[1-9]\d*))?$/.test(v)&&v===v.trim();
const commit=v=>v===null||(typeof v==='string'&&v.length===40&&SHA.test(v));
export function buildMatches(a,b){return !!a?.version&&a.version===b?.version&&a.commit===b?.commit;}
export function nativeAvailable(manifest){
  return [...(manifest?.permissions||[]),...(manifest?.optional_permissions||[])].includes('nativeMessaging');
}
export async function nativeRequest(api,action,installed,offer=null){
  if(!['status','install','rollback'].includes(action))throw Error('Unsupported updater action');
  if(!nativeAvailable(api.runtime.getManifest?.()))throw Error('Native updater permission is not declared');
  if(!await api.permissions.contains(permission)&&!await api.permissions.request(permission))throw Error('Native updater permission denied');
  const message={protocol:1,action};
  if(action!=='status'){
    if(!version(installed?.version)||!commit(installed.commit))throw Error('Installed build unavailable');
    Object.assign(message,{installedVersion:installed.version,installedCommit:installed.commit});
  }
  if(action==='install'){
    if(!offer||!['stable','test'].includes(offer.kind)||!version(offer.version))throw Error('Invalid candidate');
    Object.assign(message,{kind:offer.kind,version:offer.version});
    if(offer.kind==='test'){
      if(!commit(offer.commit)||!offer.commit)throw Error('Invalid candidate commit');
      message.commit=offer.commit;
      message.approval=offer.approval;
    }else{
      if(offer.tag!==offer.version&&offer.tag!=='v'+offer.version)throw Error('Invalid release tag');
      message.tag=offer.tag;
    }
  }
  const result=await api.runtime.sendNativeMessage(NATIVE_HOST,message);
  if(!result||typeof result!=='object')throw Error('No valid native updater response');
  if(result.status==='error')throw Error(typeof result.message==='string'?result.message:'Native updater error');
  if(action==='status'){
    if(!['ready','recoveryRequired'].includes(result.status)||!(result.version===null||version(result.version))||!commit(result.commit)||typeof result.canRollback!=='boolean'||(result.status==='ready'&&!result.version))throw Error('Invalid native status response');
  }else if(result.status!==(action==='install'?'filesInstalled':'filesRolledBack')||result.reloadRequired!==true||!version(result.version)||!commit(result.commit)||(action==='install'&&(result.version!==offer.version||!result.commit||(offer.kind==='test'&&result.commit!==offer.commit))))throw Error('Unexpected native installation response');
  return result;
}
