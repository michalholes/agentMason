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
