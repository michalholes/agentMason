import test from 'node:test';
import assert from 'node:assert/strict';
import {attachIntelligence} from '../intelligence-ui.js';

function node(tag){
 return {tag,children:[],textContent:'',value:'',attrs:{},append(...children){this.children.push(...children)},replaceChildren(...children){this.children=children},setAttribute(k,v){this.attrs[k]=v}};
}
const all=n=>[n,...n.children.flatMap(all)];
const find=(root,predicate)=>all(root).find(predicate);
const textOf=n=>all(n).map(x=>x.textContent).join(' ');
test('dashboard intelligence loads only explicitly, preserves filters, localizes and discards stale results',async()=>{
 const original=globalThis.document;globalThis.document={createElement:node};
 try{
  const panel=node('section'),calls=[],pending=[];
  const refresh=attachIntelligence(panel,(type,params)=>{calls.push({type,params});return new Promise(resolve=>pending.push(resolve));});
  const profile=(id,name)=>({id,name,github:{enabled:true,path:'queue.json',repo:'fixture/'+id}});
  const snap={language:'en',profiles:[profile('alpha','Alpha'),profile('beta','Beta')],agents:[],history:[{at:1000,packageId:'EX-001',agent:'Worker',event:'SIGNAL_SENT'}]};
  const data={at:1000,total:2,reviewBacklog:1,withoutMonitoredConversation:2,ambiguousPackages:0,statuses:{REVIEW:1,DONE:1},packages:[
   {id:'EX-001',status:'REVIEW',dependencies:['EX-002'],unresolvedDependencies:[],validDependencies:true,monitoredCount:0,issue:{state:'validated',number:1,url:'https://github.com/fixture/beta/issues/1'},pr:{state:'missing',url:null}}
  ]};
  refresh(snap);
  assert.equal(calls.length,0);
  assert.match(textOf(panel),/No queue snapshot loaded/);
  const selects=all(panel).filter(x=>x.tag==='select');
  const load=find(panel,x=>x.tag==='button'&&x.textContent==='Load queue');
  const initial=load.onclick();assert.equal(calls[0].params.profileId,'alpha');
  selects[0].value='beta';selects[0].onchange();
  const next=load.onclick();pending[0](data);await initial;
  assert.match(textOf(panel),/Loading/);
  pending[1](data);await next;
  assert.match(textOf(panel),/EX-001/);
  const link=find(panel,x=>x.tag==='a');
  assert.equal(link.href,'https://github.com/fixture/beta/issues/1');assert.equal(link.rel,'noopener noreferrer');
  assert.match(textOf(panel),/Missing/);
  selects[1].value='__unknown__';selects[1].onchange();
  refresh({...snap,language:'sk'});
  assert.equal(selects[0].value,'beta');assert.equal(selects[1].value,'__unknown__');
  assert.match(textOf(panel),/Projektový prehľad/);assert.match(textOf(panel),/Chýba/);
  assert.equal(calls.length,2);
 }finally{globalThis.document=original;}
});

function bindingFixture(){
 const panel=node('section'),calls=[],pending=[];
 const refresh=attachIntelligence(panel,(type,params)=>{calls.push({type,params});return new Promise((resolve,reject)=>pending.push({resolve,reject}));});
 const profile={id:'same-id',name:'Example',issueField:'issue',github:{enabled:true,repo:'fixture/alpha',branch:'main',path:'queue.json',collection:'tasks',idField:'id',statusField:'status',dependencyField:'dependencies'}};
 const snapshot=p=>({language:'en',profiles:[p],agents:[],history:[]});
 const data=repo=>({at:1000,total:1,reviewBacklog:0,withoutMonitoredConversation:1,ambiguousPackages:0,statuses:{READY:1},packages:[
   {id:'EX-001',status:'READY',dependencies:[],unresolvedDependencies:[],validDependencies:true,monitoredCount:0,issue:{state:'validated',number:1,url:'https://github.com/'+repo+'/issues/1'},pr:{state:'missing',url:null}}
 ]});
 refresh(snapshot(profile));
 const load=find(panel,x=>x.tag==='button'&&x.textContent==='Load queue');
 const links=()=>all(panel).filter(x=>x.tag==='a').map(x=>x.href);
 return {profile,refresh,snapshot,data,load,links,calls,pending,panel};
}
test('loaded queue is invalidated on every relevant same-ID configuration edit, not a cosmetic refresh',async()=>{
 const original=globalThis.document;globalThis.document={createElement:node};
 try{
  const variants=[['repo','fixture/beta'],['branch','release'],['path','other.json'],['collection','packages'],['idField','key'],['statusField','phase'],['dependencyField','needs'],['issueField','ticket']];
  for(const [field,value] of variants){
   const f=bindingFixture();
   const first=f.load.onclick();f.pending[0].resolve(f.data('fixture/alpha'));await first;
   assert.deepEqual(f.links(),['https://github.com/fixture/alpha/issues/1']);
   f.refresh(f.snapshot({...f.profile,name:'Renamed'}));
   assert.equal(f.links().length,1,'renaming alone retains queue');
   const edited=field==='issueField'?{...f.profile,issueField:value}:{...f.profile,github:{...f.profile.github,[field]:value}};
   f.refresh(f.snapshot(edited));
   assert.deepEqual(f.links(),[],field+' must invalidate loaded links');
   assert.match(textOf(f.panel),/No queue snapshot loaded/);
   assert.equal(f.load.disabled,false);
   assert.equal(f.calls.length,1,'configuration edits do not auto-fetch');
  }
 }finally{globalThis.document=original;}
});
test('same-ID edit invalidates in-flight success and failure, even after reverting configuration',async()=>{
 const original=globalThis.document;globalThis.document={createElement:node};
 try{
  const f=bindingFixture(),beta={...f.profile,github:{...f.profile.github,repo:'fixture/beta'}};
  const old=f.load.onclick();
  f.refresh(f.snapshot(beta));assert.equal(f.load.disabled,false);
  const mid=f.load.onclick();
  f.refresh(f.snapshot(f.profile));
  const latest=f.load.onclick();
  f.pending[0].resolve(f.data('fixture/alpha'));await old;
  f.pending[1].reject(Error('obsolete failure'));await mid;
  assert.deepEqual(f.links(),[]);
  assert.match(textOf(f.panel),/Loading/);
  assert.equal(f.load.disabled,true);
  f.pending[2].resolve(f.data('fixture/alpha'));await latest;
  assert.deepEqual(f.links(),['https://github.com/fixture/alpha/issues/1']);
  f.refresh(f.snapshot(beta));
  const fresh=f.load.onclick();f.pending[3].resolve(f.data('fixture/beta'));await fresh;
  assert.deepEqual(f.links(),['https://github.com/fixture/beta/issues/1']);
  f.refresh(f.snapshot({...beta,github:{...beta.github,enabled:false}}));
  assert.deepEqual(f.links(),[]);assert.equal(f.load.disabled,true);
  assert.match(textOf(f.panel),/No configured GitHub project/);
 }finally{globalThis.document=original;}
});
