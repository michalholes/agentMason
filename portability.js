import {profile} from './profiles.js';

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
  return {id:p.id,name:p.name,project:p.project,pattern:p.pattern,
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
export function validateConfiguration(raw) {
  requireObject(raw,'configuration');
  if(raw.format!==FORMAT||raw.version!==VERSION) throw Error('Unsupported configuration format or version');
  return {format:FORMAT,version:VERSION,profiles:cleanProfiles(raw.profiles),preferences:preferences(raw.preferences)};
}
export function previewConfiguration(raw,state) {
  const incoming=validateConfiguration(raw);
  const existing=new Map(state.profiles.map(p=>[p.id,p]));
  const added=[],updated=[],unchanged=[];
  for(const p of incoming.profiles) {
    const current=existing.get(p.id);
    (current ? (JSON.stringify(cleanProfile(current))===JSON.stringify(p)?unchanged:updated) : added).push({id:p.id,name:p.name});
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
