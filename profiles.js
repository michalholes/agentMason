import {DEFAULT_DELAY_SECONDS,config,chatKey,getPath,norm,newAgent} from './core.js';
export const PROFILE_TEMPLATE={id:'',name:'',project:'',pattern:'\\bEX-\\d{3}\\b',roleField:'role',issueField:'issue',autoRegister:false,autoStart:false,defaults:{autoContinue:true,prompt:'Pokračuj',interval:30,delay:DEFAULT_DELAY_SECONDS,maxCycles:0},github:{enabled:true,repo:'',branch:'main',path:'',collection:'tasks',idField:'id',statusField:'status',dependencyField:'dependencies',map:{ready:['ACTIVE','READY'],wait:['WAITING','PARTIAL'],stop:['BLOCKED','REVIEW','INTEGRATED','DONE','CANCELLED']},autoResume:false}};
// Missing kind is the legacy repository-backed profile format.
export const isGeneralProfile=p=>p?.kind==='general';
export const GENERAL_PROFILE_TEMPLATE={kind:'general',id:'',name:'',defaults:{autoContinue:false,prompt:'Pokračuj',interval:30,delay:DEFAULT_DELAY_SECONDS,maxCycles:0}};
export function profile(p){
 if(isGeneralProfile(p)){
  const name=String(p.name||'').trim();if(!name)throw Error('Profile name required');
  const c=config({...p.defaults,autoContinue:false,github:{enabled:false}});
  return {kind:'general',id:p.id||crypto.randomUUID(),name,project:'',pattern:'',roleField:'',issueField:'',autoRegister:false,autoStart:false,defaults:{autoContinue:false,prompt:c.prompt,interval:c.interval,delay:c.delay,maxCycles:c.maxCycles},github:c.github};
 }
 if(p.kind!==undefined&&p.kind!=='project')throw Error('Invalid profile kind');
const name=String(p.name||'').trim();if(!name)throw Error('Profile name required');const pattern=String(p.pattern||'').trim();if(!pattern)throw Error('ID pattern required');new RegExp(pattern,'gi');const project=String(p.project||'').trim();if(project&&!/^g-p-[a-zA-Z0-9]+$/.test(project))throw Error('Invalid project ID');const c=config({...p.defaults,packageId:'PROFILE',github:{...p.github,enabled:true,issue:''}});if(!c.github.path)throw Error('JSON path required');const autoRegister=p.autoRegister===true;if(autoRegister&&!project)throw Error('Project ID required for automatic registration');return {id:p.id||crypto.randomUUID(),name,project,pattern,autoRegister,autoStart:autoRegister&&p.autoStart===true,roleField:String(p.roleField||'role'),issueField:String(p.issueField||'issue'),defaults:{autoContinue:c.autoContinue,prompt:c.prompt,interval:c.interval,delay:c.delay,maxCycles:c.maxCycles},github:c.github};}
export function projectId(url){try{return new URL(url).pathname.match(/^\/g\/(g-p-[a-zA-Z0-9]+)(?:-[^/]+)?\/c\//)?.[1]||'';}catch{return '';}}
export function packageFromTitle(title,p){if(isGeneralProfile(p))return null;const matches=[...new Set((String(title||'').match(new RegExp(p.pattern,'gi'))||[]).map(norm).filter(Boolean))];return matches.length===1?matches[0]:null;}
export function profileRows(doc,p){const c=getPath(doc,p.github.collection);if(Array.isArray(c))return c;if(c&&typeof c==='object')return Object.entries(c).map(([k,v])=>v&&typeof v==='object'?{...v,[p.github.idField]:v[p.github.idField]??k}:null).filter(Boolean);throw Error('JSON collection not found');}
export function packageKey(c){return c.github.enabled&&c.github.repo&&c.packageId?`${c.github.repo.toLowerCase()}:${norm(c.packageId)}`:null;}
export function discoverGeneral(tabs,agents,p){
 const seen=new Set(agents.map(a=>a.key));
 return tabs.filter(t=>chatKey(t.url)).map(t=>{
  const key=chatKey(t.url),title=t.title||t.url;
  const duplicate=seen.has(key),unavailable=t.discarded||t.status==='loading';
  if(!duplicate&&!unavailable)seen.add(key);
  return {tabId:t.id,title,key,packageId:'',status:'',role:'',issue:'',
   reason:duplicate?'CONVERSATION_DUPLICATE':unavailable?'BULK_STALE_TAB':'',
   config:config({...p.defaults,name:title,autoContinue:false,github:{enabled:false}})};
 });
}
export function discover(tabs,agents,p,doc){if(isGeneralProfile(p))return discoverGeneral(tabs,agents,p);const rows=profileRows(doc,p),seen=new Set(agents.map(a=>a.key)),occupied=new Set(agents.map(a=>packageKey(a.config)).filter(Boolean));return tabs.filter(t=>chatKey(t.url)&&(!p.project||projectId(t.url)===p.project)).map(t=>{const key=chatKey(t.url),id=packageFromTitle(t.title,p),out={tabId:t.id,title:t.title||t.url,key,packageId:id,status:'',role:'',issue:'',reason:''};if(seen.has(key))return {...out,reason:'CONVERSATION_DUPLICATE'};seen.add(key);if(!id)return {...out,reason:'ID_NOT_UNIQUE'};const found=rows.filter(r=>norm(getPath(r,p.github.idField))===id);if(found.length!==1)return {...out,reason:'PACKAGE_NOT_UNIQUE'};const r=found[0],issue=getPath(r,p.issueField),role=String(getPath(r,p.roleField)||id),status=norm(getPath(r,p.github.statusField));const cfg=config({...p.defaults,name:role,packageId:id,github:{...p.github,issue:issue??''}});const pk=packageKey(cfg);const duplicate=occupied.has(pk);occupied.add(pk);return {...out,role,issue:cfg.github.issue,status,config:cfg,reason:duplicate?'PACKAGE_DUPLICATE':p.github.map.stop.includes(status)?'TERMINAL':!p.github.map.ready.includes(status)&&!p.github.map.wait.includes(status)?'UNKNOWN_STATUS':''};});}
