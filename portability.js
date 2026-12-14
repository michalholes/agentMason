import {profile,isGeneralProfile} from './profiles.js';

export const FORMAT = 'agentmason.configuration';
export const VERSION = 1;
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const requireObject = (value, label) => {if (!object(value)) throw Error('Invalid '+label); return value;};

// Explicit projection: never copy storage, credentials, agents or history wholesale.
function cleanProfile(raw) {
  requireObject(raw,'profile');
  if(typeof raw.id !== 'string' || !raw.id.trim()) throw Error('Profile ID required');
  requireObject(raw.defaults,'profile defaults');
  requireObject(raw.github,'profile GitHub settings');
  const p = profile(raw);
  return {...(isGeneralProfile(p)?{kind:p.kind}:{}),id:p.id,name:p.name,project:p.project,pattern:p.pattern,
    roleField:p.roleField,issueField:p.issueField,autoRegister:p.autoRegister,
    autoStart:p.autoStart,defaults:p.defaults,github:p.github};
}
function cleanProfiles(raw) {
  if(!Array.isArray(raw)) throw Error('Invalid profiles');
  const result=raw.map(cleanProfile);
  if(new Set(result.map(p=>p.id)).size!==result.length) throw Error('Duplicate profile ID');
  return result;
}
function preferences(raw) {
  requireObject(raw,'preferences');
  if(!['sk','en'].includes(raw.language)||!['system','light','dark'].includes(raw.theme)) throw Error('Invalid preferences');
  return {language:raw.language,theme:raw.theme};
}
export function exportConfiguration(state) {
  return {format:FORMAT,version:VERSION,profiles:cleanProfiles(state.profiles),
    preferences:preferences(state)};
}
function validateInputProfile(p) {
  requireObject(p,'profile');
  const defaults=requireObject(p.defaults,'defaults'),g=requireObject(p.github,'GitHub settings'),map=requireObject(g.map,'status mapping');
  for(const key of ['id','name','project','pattern','roleField','issueField'])if(typeof p[key]!=='string')throw Error('Invalid profile '+key);
  for(const key of ['autoRegister','autoStart'])if(typeof p[key]!=='boolean')throw Error('Invalid profile '+key);
  if(p.autoStart&&!p.autoRegister)throw Error('Auto-start requires auto-registration');
  if(typeof defaults.prompt!=='string'||!defaults.prompt.trim()||typeof defaults.autoContinue!=='boolean')throw Error('Invalid profile defaults');
  for(const [key,min] of [['interval',30],['delay',0],['maxCycles',0]])if(!Number.isSafeInteger(defaults[key])||defaults[key]<min)throw Error('Invalid '+key);
  for(const key of ['repo','branch','path','collection','idField','statusField','dependencyField'])if(typeof g[key]!=='string')throw Error('Invalid GitHub '+key);
  if(typeof g.autoResume!=='boolean'||g.enabled!==!isGeneralProfile(p))throw Error('Invalid GitHub settings');
  if(isGeneralProfile(p)&&(p.autoRegister||p.autoStart||defaults.autoContinue||p.project||p.pattern||p.roleField||p.issueField||g.repo||g.path||g.issue||g.autoResume))throw Error('Invalid general profile settings');
  for(const key of ['ready','wait','stop'])if(!Array.isArray(map[key])||map[key].some(v=>typeof v!=='string'))throw Error('Invalid status map '+key);
  return p;
}
export function validateConfiguration(raw) {
  requireObject(raw,'configuration');
  if(raw.format!==FORMAT||raw.version!==VERSION) throw Error('Unsupported configuration format or version');
  return {format:FORMAT,version:VERSION,profiles:cleanProfiles(Array.isArray(raw.profiles)?raw.profiles.map(validateInputProfile):raw.profiles),preferences:preferences(raw.preferences)};
}
export function previewConfiguration(raw,state) {
  const incoming=validateConfiguration(raw);
  const existing=new Map(state.profiles.map(p=>[p.id,p]));
  const added=[],updated=[],unchanged=[];
  for(const p of incoming.profiles) {
    const current=existing.get(p.id);
    if(!current){added.push({id:p.id,name:p.name,after:p});continue;}
    const before=cleanProfile(current);
    if(JSON.stringify(before)===JSON.stringify(p))unchanged.push({id:p.id,name:p.name});
    else updated.push({id:p.id,name:p.name,before,after:p});
  }
  const changes={added,updated,unchanged,preferences:{before:preferences(state),after:incoming.preferences}};
  // A serial worker checks this snapshot before committing, preventing stale previews.
  return {changes,revision:JSON.stringify(exportConfiguration(state)),configuration:incoming};
}
export function applyConfiguration(raw,state,revision) {
  const p=previewConfiguration(raw,state);
  if(p.revision!==revision) throw Error('Configuration changed; preview again');
  const incoming=new Map(p.configuration.profiles.map(x=>[x.id,x]));
  const profiles=state.profiles.map(x=>incoming.get(x.id)||x);
  const existing=new Set(state.profiles.map(x=>x.id));
  profiles.push(...p.configuration.profiles.filter(x=>!existing.has(x.id)));
  return {...state,...p.configuration.preferences,profiles};
}
