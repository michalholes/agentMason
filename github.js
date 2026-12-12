import {evaluateGithub} from './core.js';
import {normalizeGithubHealth,recordGithubResponse,githubBackoffActive,githubHttpError} from './github-health.js';
export function endpoints(g){const base='https://api.github.com/repos/'+g.repo.split('/').map(encodeURIComponent).join('/');return {issue:g.issue?base+'/issues/'+encodeURIComponent(g.issue):null,doc:g.path?base+'/contents/'+g.path.split('/').map(encodeURIComponent).join('/')+(g.branch?'?ref='+encodeURIComponent(g.branch):''):null};}
export function githubClient(token='',fetcher=fetch,{health=normalizeGithubHealth(),now=Date.now,onHealth=async()=>{}}={}){
  const cache=new Map();let queue=Promise.resolve();
  return async function get(url){
    if(!url)return null;
    if(!cache.has(url)){
      const request=queue.then(async()=>{
        if(githubBackoffActive(health,now()))throw Error('GitHub rate limit: retry after '+new Date(health.backoffUntil).toISOString());
        let response;
        try{response=await fetcher(url,{method:'GET',headers:{Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28',...(token?{Authorization:'Bearer '+token}:{})},redirect:'error',signal:AbortSignal.timeout(10000)});}
        catch{health.lastError='GitHub network error: Check connection and permissions';await onHealth(health);throw Error(health.lastError);}
        recordGithubResponse(health,response,now());
        if(!response.ok){await onHealth(health);throw Error(githubHttpError(response.status));}
        let data;
        try{data=await response.json();}catch{health.lastError='Invalid GitHub response: Check API access';await onHealth(health);throw Error(health.lastError);}
        health.lastSuccessAt=now();health.lastError=null;await onHealth(health);return data;
      });
      cache.set(url,request);queue=request.catch(()=>{});
    }
    return cache.get(url);
  };
}
export async function checkGithub(a,get){const g=a.config.github;if(!g.enabled)return null;try{const e=endpoints(g);const [issue,file]=await Promise.all([get(e.issue),get(e.doc)]);let doc=null;if(file){if(file.type!=='file'||file.encoding!=='base64'||typeof file.content!=='string')throw Error('Unsupported file format');doc=JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(file.content.replace(/\s/g,'')),c=>c.charCodeAt(0))));}return evaluateGithub(g,a.config.packageId,doc,issue);}catch(e){return {kind:'unknown',status:'',reason:'GH_ERROR: '+String(e.message).slice(0,120)};}}

export async function readProfileDocument(p,get){const file=await get(endpoints(p.github).doc);if(!file||file.type!=='file'||file.encoding!=='base64'||typeof file.content!=='string')throw Error('Unsupported file format');return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(file.content.replace(/\s/g,'')),c=>c.charCodeAt(0))));}
