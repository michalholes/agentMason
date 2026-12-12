// Local GitHub health metadata; no credentials or response bodies are retained.
const MINUTE=60_000;
const header=(response,key)=>response.headers?.get?.(key)??null;
const nonnegative=value=>{
  if(value===null||value===undefined||String(value).trim()==='')return null;
  const n=Number(value);return Number.isFinite(n)&&n>=0?n:null;
};
export function retryDeadline(response,now=Date.now()){
  const retry=header(response,'retry-after');
  const remaining=header(response,'x-ratelimit-remaining');
  const exhausted=remaining!==null&&nonnegative(remaining)===0;
  const status=response.status;
  const limited=status===429||(status===403&&(exhausted||retry!==null))||(!response.ok&&retry!==null);
  if(!limited&&!exhausted)return null;
  const seconds=nonnegative(retry);
  const retryAt=seconds!==null?now+seconds*1000:retry===null?NaN:Date.parse(retry);
  const reset=nonnegative(header(response,'x-ratelimit-reset'));
  const resetAt=reset===null?0:reset*1000;
  const future=[retryAt,resetAt].filter(t=>Number.isFinite(t)&&t>now);
  return future.length?Math.max(...future):now+MINUTE;
}
export function normalizeGithubHealth(value){
  const time=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0?x:null;
  return {lastSuccessAt:time(value?.lastSuccessAt),backoffUntil:time(value?.backoffUntil),lastError:typeof value?.lastError==='string'?value.lastError.slice(0,120):null};
}
export function githubHttpError(status){
  if(status===401)return 'HTTP 401: Check GitHub credentials';
  if(status===403)return 'HTTP 403: Check GitHub access or rate limits';
  if(status===404)return 'HTTP 404: Check repository, issue, path and access';
  if(status===429)return 'HTTP 429: GitHub rate limit';
  if(status>=500)return 'HTTP '+status+': GitHub service unavailable';
  return 'HTTP '+status;
}
export function recordGithubResponse(health,response,now=Date.now()){
  const deadline=retryDeadline(response,now);
  if(deadline!==null)health.backoffUntil=Math.max(health.backoffUntil??0,deadline);
  else if((health.backoffUntil??0)<=now)health.backoffUntil=null;
  if(!response.ok)health.lastError=githubHttpError(response.status);
  return deadline;
}
export function githubBackoffActive(health,now=Date.now()){
  return (health.backoffUntil??0)>now;
}
