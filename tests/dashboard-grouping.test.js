import {test} from 'node:test';
import assert from 'node:assert/strict';

test('dashboard groups tracked rows without changing agents, history or actions',async()=>{
  const makeNode=(tag='div')=>({
    tag,children:[],dataset:{},attrs:{},style:{},hidden:false,textContent:'',value:'',
    get options(){return this.children;},
    get selectedOptions(){return this.children.filter(x=>x.value===this.value);},
    addEventListener(type,fn){this['on'+type]=fn;},
    querySelectorAll(){return [];},
    contains(){return false;},
    append(...children){this.children.push(...children);},
    replaceChildren(...children){this.children=children;},
    setAttribute(key,value){this.attrs[key]=value;},
    removeAttribute(key){delete this.attrs[key];}
  });
  const nodes=new Map();
  const byId=id=>{if(!nodes.has(id))nodes.set(id,makeNode());return nodes.get(id);};
  byId("modelPreferencesPanel").querySelector=selector=>byId(selector.slice(1));
  const document={documentElement:makeNode('html'),getElementById:byId,createElement:makeNode,querySelectorAll:()=>[]};
  const profiles=[
    {id:'p1',name:'Example',project:'g-p-abc',github:{repo:'fixture/alpha'}},
    {id:'p2',name:'Example',project:'g-p-def',github:{repo:'fixture/beta'}}
  ];
  const agent=(id,project,repo)=>({id,key:'https://chatgpt.com/c/'+id,url:project?'https://chatgpt.com/g/'+project+'-fixture/c/'+id:'https://chatgpt.com/c/'+id,tabId:id,config:{name:'A01',packageId:'EX-'+id,github:{repo},autoContinue:false,maxCycles:0},mode:'stopped',state:'STOPPED',cycles:2});
  const agents=[agent('one','g-p-abc','fixture/alpha'),agent('two','g-p-def','fixture/beta'),agent('three','','FIXTURE/ALPHA'),agent('four','g-p-other','fixture/alpha'),agent('five','','')];
  let snapshot={language:'en',theme:'system',automationEnabled:false,diagnosticSettings:{inactivityMinutes:7,generationMinutes:19},profiles,agents,tabs:agents.slice(0,2).map(a=>({id:a.tabId,url:a.url,title:a.id})),history:[{at:1,agent:'A01',packageId:'EX-one',event:'fixture'}],pendingDiscovery:[{title:'Pending fixture',packageId:'EX-999',profileName:'Example',reason:'GH_WAIT'}]};
  snapshot.portableInventory=[{key:agents[0].key,url:agents[0].url,config:{name:'Example',packageId:'EX-one'}},{key:'https://chatgpt.com/c/remote',url:'https://chatgpt.com/c/remote',config:{name:'Remote',packageId:'EX-999'}}];
  byId('dashboardSort').value='activity-desc';
  const before=JSON.stringify(agents),messages=[];let change;
  const chrome={runtime:{sendMessage:async message=>{messages.push(message);return {ok:true,data:message.type==='list'?snapshot:message.type==='cloudStatus'?{configured:false,account:null,candidate:null}:null};}},storage:{local:{get:async()=>({}),set:async()=>{}},onChanged:{addListener:fn=>{change=fn;}}}};
  const original={document:globalThis.document,chrome:globalThis.chrome,setInterval:globalThis.setInterval};
  Object.assign(globalThis,{document,chrome,setInterval:()=>0});
  const settle=()=>new Promise(resolve=>setTimeout(resolve,0));
  const rows=()=>byId('rows').children;
  const headers=()=>rows().filter(r=>r.className==='project-heading').map(r=>r.children[0].children[0]);
  try{
    await import('../dashboard.js');
    await settle();
    assert.equal(rows().length,8);
    byId('dashboardProject').value='profile:p1';
    byId('dashboardProject').onchange();
    assert.equal(rows().length,3);
    change({watchdog:{}},'local');
    await settle();
    assert.equal(byId('dashboardProject').value,'profile:p1');
    assert.equal(rows().length,3);
    byId('dashboardReset').onclick();
    assert.equal(rows().length,8);
    assert.equal(byId('automationEnabled').checked,false);
    assert.equal(byId('automationStatus').textContent,'Disabled');
    assert.equal(byId('inactivityMinutes').value,7);
    assert.equal(byId('generationMinutes').value,19);
    assert.deepEqual(headers().map(h=>h.textContent),['▾ Example (2)','▾ Example (1)','▾ No unambiguous project profile (2)']);
    assert.equal(byId('history').children.length,1);
    assert.equal(byId('portableInventoryRows').children.length,2);
    assert.equal(byId('portableInventoryRows').children[0].children[2].textContent,'Local record exists');
    assert.equal(byId('portableInventoryRows').children[1].children[2].textContent,'Inventory only');
    assert.equal(byId('pendingDiscoveryRows').children.length,1);
    assert.equal(byId('metrics').children[0].children[1].textContent,5);
    const toggle=headers()[0];
    const messageCount=messages.length;
    toggle.onclick();
    assert.equal(toggle.attrs['aria-expanded'],'false');
    assert.equal(rows()[1].hidden,true);
    assert.equal(rows()[2].hidden,true);
    assert.equal(rows()[4].hidden,false);
    assert.equal(messages.length,messageCount);
    snapshot={...snapshot,language:'sk',theme:'dark',profiles:[{...profiles[0],name:'Renamed'},profiles[1]]};
    change({watchdog:{}},'local');
    await settle();
    assert.equal(headers()[0].textContent,'▸ Renamed (2)');
    assert.equal(byId('automationStatus').textContent,'Vypnutá');
    assert.equal(byId('portableInventoryRows').children[1].children[2].textContent,'Iba v inventári');
    assert.equal(headers()[2].textContent,'▾ Bez jednoznačného projektového profilu (2)');
    assert.equal(rows()[1].hidden,true);
    headers()[0].onclick();
    assert.equal(rows()[1].hidden,false);
    assert.equal(headers()[0].attrs['aria-expanded'],'true');
    const row=rows().find(r=>r.children[0]?.children[0]?.textContent==='EX-three');
    assert.equal(row.children[0].children.length,1);
    const status=row.children[1], info=status.children[0].children.find(n=>n.className==='status-toggle');
    const details=status.children[1], identity=details.children[0];
    assert.equal(details.hidden,true);
    info.onclick();
    assert.equal(details.hidden,false);
    assert.deepEqual(identity.children.slice(1).map(n=>n.textContent),[
      'Identifikátor balíka: EX-three','Rola / vlastné označenie: A01','Profil: Renamed','Režim pokračovania: Manuálny režim'
    ]);
    const unmatched=rows().find(r=>r.children[0]?.children[0]?.textContent==='EX-four');
    assert.equal(unmatched.children[1].children[1].children[0].children[3].textContent,'Profil: Nepriradený alebo nejednoznačný');
    const start=row.children[6].children[0].children[0];
    await start.onclick();
    assert.ok(messages.some(m=>m.type==='action'&&m.id==='three'&&m.action==='start'));
    assert.equal(JSON.stringify(agents),before);
    snapshot={...snapshot,agents:[]};
    change({watchdog:{}},'local');
    await settle();
    assert.equal(rows().length,0);
    assert.equal(byId('empty').hidden,false);
    assert.equal(byId('notice').textContent,'');
  }finally{Object.assign(globalThis,original);}
});
