const RELEASES='https://github.com/michalholes/agentMason/releases';
export const RELEASE_API='https://api.github.com/repos/michalholes/agentMason/releases/latest';
function parts(v){
  const m=String(v).match(/^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:\.(0|[1-9]\d*))?$/);
  if(!m||m[0]!==String(v))throw Error('Unsupported release version');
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

// A06 maintains this public approval record; a main commit is not itself approval.
export const TEST_BUILD_API='https://api.github.com/repos/michalholes/agentMason/contents/approved-test-build.json?ref=main';
const REPO='https://github.com/michalholes/agentMason';
const SHA=/^[a-f0-9]{40}$/;
const validSHA=s=>typeof s==='string'&&s.length===40&&SHA.test(s);
const APPROVAL=/^https:\/\/github\.com\/michalholes\/agentMason\/issues\/[1-9]\d*(?:#issuecomment-[1-9]\d*)?$/;
const validApproval=s=>typeof s==='string'&&s===s.trim()&&APPROVAL.test(s);
export function installedBuild(manifest){
  const version=manifest?.version;
  if(typeof version!=='string')return {version:null,commit:null};
  parts(version);
  const marker=typeof manifest.version_name==='string'&&manifest.version_name.match(/^(.+) \((?:test|stable) ([a-f0-9]{40})\)$/);
  return {version,commit:marker&&marker[0]===manifest.version_name&&marker[1]===version?marker[2]:null};
}
export function parseApprovedBuild(record,installed){
  if(!record||record.schema!==1||!Object.hasOwn(record,'approved'))throw Error('Invalid test build metadata');
  if(record.approved===null)return {status:'noApproved',current:installed.version};
  const b=record.approved;
  if(!b||typeof b.version!=='string'||!/^\d/.test(b.version)||!validSHA(b.commit)||!validApproval(b.approval))throw Error('Invalid approved test build');
  parts(b.version);
  if(installed.commit===b.commit&&installed.version!==b.version)throw Error('Installed build marker/version mismatch');
  return {status:installed.commit===b.commit?'sameBuild':installed.commit?'differentBuild':'unknownBuild',
    current:installed.version,latest:b.version,commit:b.commit,approval:b.approval,url:REPO+'/archive/'+b.commit+'.zip'};
}
export async function checkTestBuild(installed,fetcher=fetch){
  const response=await fetcher(TEST_BUILD_API,{method:'GET',credentials:'omit',cache:'no-store',redirect:'error',headers:{Accept:'application/vnd.github.raw+json'}});
  if(response.status===404)return {status:'catalogMissing',current:installed.version};
  if(!response.ok)throw Error('GitHub test build check: HTTP '+response.status);
  const result=parseApprovedBuild(await response.json(),installed);
  if(result.commit){
    const manifestResponse=await fetcher('https://api.github.com/repos/michalholes/agentMason/contents/manifest.json?ref='+result.commit,{method:'GET',credentials:'omit',cache:'no-store',redirect:'error',headers:{Accept:'application/vnd.github.raw+json'}});
    if(!manifestResponse.ok)throw Error('Approved commit manifest check: HTTP '+manifestResponse.status);
    const manifest=await manifestResponse.json();
    if(manifest?.version!==result.latest||manifest?.manifest_version!==3||manifest?.name!=='AgentMason')throw Error('Approved commit manifest mismatch');
  }
  return result;
}
export function downloadCandidate(kind,result){
  if(kind==='stable'&&result?.status==='available'){
    if(typeof result.latest!=='string')throw Error('Invalid release version');
    parts(result.latest);
    return {identity:result.latest,url:REPO+'/archive/refs/tags/'+encodeURIComponent(result.latest)+'.zip'};
  }
  if(kind==='test'&&['differentBuild','unknownBuild'].includes(result?.status)){
    if(!validSHA(result.commit)||typeof result.latest!=='string'||!validApproval(result.approval))throw Error('Invalid approved test build');
    parts(result.latest);
    return {identity:JSON.stringify([result.commit,result.latest,result.approval]),url:REPO+'/archive/'+result.commit+'.zip'};
  }
  return null;
}
