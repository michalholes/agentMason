// Chrome OAuth adapter for the approved appDataFolder scope. Tokens never
// leave this closure or enter extension storage or runtime message responses.
export const DRIVE_SCOPE='https://www.googleapis.com/auth/drive.appdata';
export const DRIVE_ORIGIN='https://www.googleapis.com/*';
export function driveConfigured(manifest){
  const scopes=manifest?.oauth2?.scopes;
  return !!manifest?.oauth2?.client_id&&Array.isArray(scopes)&&scopes.length===1&&scopes[0]===DRIVE_SCOPE&&
    (manifest.permissions||[]).includes('identity')&&
    [...(manifest.host_permissions||[]),...(manifest.optional_host_permissions||[])].includes(DRIVE_ORIGIN);
}
export function createDriveAccount({identity,manifest,permissions,fetcher=fetch}){
  let candidate=null,active=null;
  const configured=driveConfigured(manifest)&&typeof identity?.getAuthToken==='function';
  async function request(grant,url,options={}){
    const u=new URL(url);
    if(u.origin!=='https://www.googleapis.com'||!/^\/(?:drive\/v3\/(?:about|files(?:\/[^/]+)?)|upload\/drive\/v3\/files)$/.test(u.pathname))throw Error('Unexpected Drive endpoint');
    const headers=new Headers(options.headers||{});
    headers.set('Authorization','Bearer '+grant.token);
    return fetcher(u.href,{...options,headers,credentials:'omit',redirect:'error'});
  }
  async function identify(grant){
    const url='https://www.googleapis.com/drive/v3/about?fields=user(permissionId,emailAddress,displayName)';
    const response=await request(grant,url,{method:'GET'});
    if(!response.ok)throw Error('Drive account verification failed: HTTP '+response.status);
    const user=(await response.json()).user;
    if(typeof user?.permissionId!=='string'||!user.permissionId||typeof user.emailAddress!=='string'||!user.emailAddress)throw Error('Drive account could not be identified');
    return {id:user.permissionId,email:user.emailAddress,name:typeof user.displayName==='string'?user.displayName:''};
  }
  function status(){return {configured,account:active?.account??null,candidate:candidate?.account??null};}
  async function acquire(interactive){
    if(!configured)throw Error('Drive OAuth client is not configured in this build');
    if(!await permissions.contains({origins:[DRIVE_ORIGIN]}))throw Error('Drive API permission is not granted');
    const grant=await identity.getAuthToken({interactive,scopes:[DRIVE_SCOPE]});
    if(typeof grant?.token!=='string'||!grant.token||!grant.grantedScopes?.includes(DRIVE_SCOPE))throw Error('Drive scope was not granted');
    const account=await identify(grant);
    return {token:grant.token,account};
  }
  async function begin(){
    active=null;candidate=null;
    candidate=await acquire(true);
    return candidate.account;
  }
  async function resume(expectedId){
    if(typeof expectedId!=='string'||!expectedId)throw Error('Confirmed account required');
    active=null;candidate=null;
    const grant=await acquire(false);
    if(grant.account.id!==expectedId)throw Error('Confirmed Drive account changed; reconnect');
    active=grant;
    return active.account;
  }
  function confirm(id){
    if(!candidate||candidate.account.id!==id)throw Error('Select and confirm the displayed Drive account first');
    active=candidate;candidate=null;
    return active.account;
  }
  async function disconnect(){
    const tokens=[...new Set([candidate?.token,active?.token].filter(Boolean))];
    candidate=null;active=null;
    for(const token of tokens)await identity.removeCachedAuthToken({token});
    return true;
  }
  // Chrome's Identity API supports invalidating an expired cached token and
  // obtaining a fresh one noninteractively. Never switch confirmed accounts.
  async function renew(session,failedToken){
    if(active!==session)throw Error('Confirmed Drive account changed; reconnect');
    if(session.token!==failedToken)return;
    if(!session.renewal){
      session.renewal=(async()=>{
        try{
          await identity.removeCachedAuthToken({token:failedToken});
          if(active!==session)throw Error('Session changed');
          const grant=await acquire(false);
          if(active!==session||grant.account.id!==session.account.id)throw Error('Session changed');
          session.token=grant.token;
        }catch{
          if(active===session){active=null;candidate=null;}
          throw Error('Drive authorization expired; reconnect');
        }
      })().finally(()=>{delete session.renewal;});
    }
    await session.renewal;
  }
  async function authorizedFetch(url,options={}){
    if(!active)throw Error('Confirm a Drive account first');
    const session=active;
    if(session.renewal)await session.renewal;
    if(active!==session)throw Error('Confirmed Drive account changed; reconnect');
    const token=session.token;
    let result=await request({token},url,options);
    if(active!==session)throw Error('Confirmed Drive account changed; reconnect');
    if(result.status!==401)return result;
    await renew(session,token);
    if(active!==session)throw Error('Confirmed Drive account changed; reconnect');
    // Only replay after an explicit HTTP 401, not after a network failure,
    // a timeout, a permission denial (403), or an ambiguous write outcome.
    const renewedToken=session.token;
    result=await request({token:renewedToken},url,options);
    if(active!==session)throw Error('Confirmed Drive account changed; reconnect');
    if(result.status===401){
      if(session.token===renewedToken){
        active=null;candidate=null;
        await identity.removeCachedAuthToken({token:renewedToken}).catch(()=>{});
      }
      throw Error('Drive authorization expired; reconnect');
    }
    return result;
  }
  return {status,begin,confirm,resume,disconnect,authorizedFetch};
}
