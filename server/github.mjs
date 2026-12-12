export function createQueueReader({fetchImpl=globalThis.fetch,token,timeoutMs=10000}={}){
  return async function readQueue(project){
    if(!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(project?.repository) ||
       !/^[A-Za-z0-9_/-]+\.json$/.test(project?.queuePath))
      throw new Error('Invalid project mapping');
    const path=project.queuePath.split('/').map(encodeURIComponent).join('/');
    const url='https://api.github.com/repos/'+project.repository+'/contents/'+path+'?ref=main';
    const headers={Accept:'application/vnd.github.raw+json','X-GitHub-Api-Version':'2022-11-28'};
    if(token)headers.Authorization='Bearer '+token;
    const response=await fetchImpl(url,{method:'GET',headers,redirect:'error',signal:AbortSignal.timeout(timeoutMs)});
    if(!response.ok)throw new Error('GitHub queue unavailable: HTTP '+response.status);
    const queue=await response.json();
    if(!Array.isArray(queue?.packages))throw new Error('Invalid GitHub queue');
    return queue;
  };
}
