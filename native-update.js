// Explicit dashboard-only Native Messaging. Never schedule a host request.
export const NATIVE_HOST='com.agentmason.updater';
const permission={permissions:['nativeMessaging']};
const SHA=/^[a-f0-9]{40}$/;
const version=v=>typeof v==='string'&&/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:\.(0|[1-9]\d*))?$/.test(v)&&v===v.trim();
const commit=v=>v===null||(typeof v==='string'&&v.length===40&&SHA.test(v));
// Chrome may keep permission-gated runtime bindings absent in a document that
// existed before the optional permission was granted. A grant is not a host call.
const diagnostics={
  PERMISSION_NOT_DECLARED:['Native updater permission is not declared','Oprávnenie aktualizátora nie je deklarované.'],
  PERMISSION_API_UNAVAILABLE:['Chrome permission API unavailable. Open the dashboard from the loaded extension.','API oprávnení Chrome nie je dostupné. Otvorte dashboard načítaného rozšírenia.'],
  PERMISSION_DENIED:['Native updater permission denied','Oprávnenie aktualizátora bolo zamietnuté.'],
  PERMISSION_NOT_ACTIVE:['Native updater permission is not active. Check Chrome permissions.','Oprávnenie aktualizátora nie je aktívne. Skontrolujte oprávnenia Chrome.'],
  PERMISSION_CHECK_FAILED:['Chrome could not check or request the native updater permission','Chrome nedokázal overiť alebo vyžiadať oprávnenie aktualizátora.'],
  BINDING_UNAVAILABLE:['Permission granted, but Native Messaging API is unavailable in this dashboard document. Refresh this dashboard page (Ctrl+R), then click Check local updater again. If it persists in a fresh dashboard, check Chrome support and policy; use ZIP.','Oprávnenie je udelené, ale API Native Messaging v tomto dokumente dashboardu nie je dostupné. Obnovte túto stránku dashboardu (Ctrl+R) a znova kliknite na Overiť lokálny aktualizátor. Ak chyba pretrváva v novom dashboarde, skontrolujte podporu a pravidlá Chrome; použite ZIP.'],
  HOST_NOT_FOUND:['Chrome could not find the native updater host. Check the user-level setup and exact host registration.','Chrome nenašiel lokálneho aktualizátora. Skontrolujte používateľskú inštaláciu a registráciu hosta.'],
  HOST_FORBIDDEN:['Chrome forbids access to the native updater host. Check the registered extension ID and applicable policy; do not bypass restrictions.','Chrome zakazuje prístup k aktualizátoru. Skontrolujte ID rozšírenia v registrácii a platné pravidlá; neobchádzajte obmedzenia.'],
  HOST_START_FAILED:['Chrome could not start the native updater host. Check local executable availability and permitted execution.','Chrome nedokázal spustiť lokálneho aktualizátora. Skontrolujte dostupnosť a povolené spustenie programu.'],
  HOST_COMMUNICATION_FAILED:['Native updater communication failed; installation outcome is unverified. Check local status before retrying or reloading.','Komunikácia s aktualizátorom zlyhala; výsledok inštalácie nie je overený. Pred opakovaním alebo načítaním skontrolujte lokálny stav.']
};
export class NativeUpdateError extends Error {
  constructor(code,detail){
    const language=globalThis.document?.documentElement?.lang?.toLowerCase().startsWith('sk')?1:0;
    super(diagnostics[code][language]+(detail?' ('+detail+')':''));
    this.name='NativeUpdateError';this.code=code;
  }
}
function transportError(error){
  const detail=error?.message||String(error);
  const code=/specified native messaging host not found/i.test(detail)?'HOST_NOT_FOUND':
    /access to the specified native messaging host is forbidden/i.test(detail)?'HOST_FORBIDDEN':
    /failed to start native messaging host/i.test(detail)?'HOST_START_FAILED':'HOST_COMMUNICATION_FAILED';
  return new NativeUpdateError(code,detail);
}
async function requireNativeBinding(api){
  if(!nativeAvailable(api?.runtime?.getManifest?.()))throw new NativeUpdateError('PERMISSION_NOT_DECLARED');
  if(typeof api.permissions?.contains!=='function'||typeof api.permissions?.request!=='function')throw new NativeUpdateError('PERMISSION_API_UNAVAILABLE');
  try{
    if(!await api.permissions.contains(permission)){
      if(!await api.permissions.request(permission))throw new NativeUpdateError('PERMISSION_DENIED');
      if(!await api.permissions.contains(permission))throw new NativeUpdateError('PERMISSION_NOT_ACTIVE');
    }
  }catch(error){
    if(error instanceof NativeUpdateError)throw error;
    throw new NativeUpdateError('PERMISSION_CHECK_FAILED',error?.message||String(error));
  }
  // Do not invoke another transport or retry automatically. A fresh dashboard
  // document and a new explicit action are needed if the binding is missing.
  if(typeof api.runtime.sendNativeMessage!=='function')throw new NativeUpdateError('BINDING_UNAVAILABLE');
}
export function buildMatches(a,b){return !!a?.version&&a.version===b?.version&&a.commit===b?.commit;}
export function nativeAvailable(manifest){
  return [...(manifest?.permissions||[]),...(manifest?.optional_permissions||[])].includes('nativeMessaging');
}
export async function nativeRequest(api,action,installed,offer=null){
  if(!['status','install','rollback'].includes(action))throw Error('Unsupported updater action');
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
  await requireNativeBinding(api);
  let result;
  try{result=await api.runtime.sendNativeMessage(NATIVE_HOST,message);}
  catch(error){throw transportError(error);}
  if(!result||typeof result!=='object')throw Error('No valid native updater response');
  if(result.status==='error')throw Error(typeof result.message==='string'?result.message:'Native updater error');
  if(action==='status'){
    if(!['ready','recoveryRequired'].includes(result.status)||!(result.version===null||version(result.version))||!commit(result.commit)||typeof result.canRollback!=='boolean'||(result.status==='ready'&&!result.version))throw Error('Invalid native status response');
  }else if(result.status!==(action==='install'?'filesInstalled':'filesRolledBack')||result.reloadRequired!==true||!version(result.version)||!commit(result.commit)||(action==='install'&&(result.version!==offer.version||!result.commit||(offer.kind==='test'&&result.commit!==offer.commit))))throw Error('Unexpected native installation response');
  return result;
}
