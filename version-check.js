const RELEASES='https://github.com/michalholes/agentMason/releases';
export const RELEASE_API='https://api.github.com/repos/michalholes/agentMason/releases/latest';
function parts(v){
  const m=String(v).match(/^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:\.(0|[1-9]\d*))?$/);
  if(!m)throw Error('Unsupported release version');
  const p=m.slice(1).map(n=>Number(n||0));
  if(!p.every(Number.isSafeInteger))throw Error('Unsupported release version');
  return p;
}
export function compareVersions(a,b){const x=parts(a),y=parts(b);for(let i=0;i<4;i++){if(x[i]!==y[i])return x[i]>y[i]?1:-1;}return 0;}
export async function checkRelease(current,fetcher=fetch){
  const response=await fetcher(RELEASE_API,{method:'GET',credentials:'omit',cache:'no-store',redirect:'error',headers:{Accept:'application/vnd.github+json'}});
  if(response.status===404)return {status:'noRelease',url:RELEASES,current};
  if(!response.ok)throw Error('GitHub release check: HTTP '+response.status);
  const release=await response.json();
  if(release.draft!==false||release.prerelease!==false||typeof release.tag_name!=='string')throw Error('Unexpected release response');
  const latest=release.tag_name;
  return {status:compareVersions(latest,current)>0?'available':'current',current,latest,url:RELEASES+'/tag/'+encodeURIComponent(latest)};
}
