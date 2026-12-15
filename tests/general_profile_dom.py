"""Synthetic local dashboard only; no real account, tabs or GitHub requests."""
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
mock = r'''(() => {
const project={id:'fixture-project',name:'Example project',project:'g-p-fixture',pattern:'\\bEX-\\d{3}\\b',autoRegister:false,autoStart:false,defaults:{prompt:'Continue',interval:30,delay:0,maxCycles:0,autoContinue:true},github:{enabled:true,repo:'fixture/project',branch:'main',path:'queue.json',collection:'tasks',idField:'id',statusField:'status',dependencyField:'dependencies',map:{ready:['READY'],wait:['WAITING'],stop:['DONE']}}};
const tabs=[{id:1,title:'Fictional brainstorming',url:'https://chatgpt.com/c/fictional-one'},{id:2,title:'Another ordinary topic',url:'https://chatgpt.com/c/fictional-two'},{id:3,title:'Unselected discussion',url:'https://chatgpt.com/c/fictional-three'}];
window.requests=[];window.permissionCalls=0;
window.mockSnapshot={language:'en',theme:'system',hasToken:false,history:[],profiles:[project],agents:[],tabs,automationEnabled:true};
let stored={};
window.chrome={
 runtime:{sendMessage:async m=>{
  requests.push(m);
  if(m.type==='list')return {ok:true,data:structuredClone(mockSnapshot)};
  if(m.type==='settings'){Object.assign(mockSnapshot,m);return {ok:true,data:true};}
  if(m.type==='profileSave'){mockSnapshot.profiles=mockSnapshot.profiles.filter(p=>p.id!==m.profile.id);mockSnapshot.profiles.push(m.profile);return {ok:true,data:true};}
  const p=mockSnapshot.profiles.find(p=>p.id===m.profileId);
  const config=t=>({...p.defaults,name:t.title,packageId:'',github:{enabled:false}});
  if(m.type==='discover'&&p.kind==='general')return {ok:true,data:tabs.map(t=>({...t,tabId:t.id,key:t.url,packageId:'',reason:'',scanMapping:'fictional-local-scan',config:config(t)}))};
  if(m.type==='bulkAdd'&&p.kind==='general'){
   const selected=tabs.filter(t=>m.tabIds.includes(t.id));
   mockSnapshot.agents.push(...selected.map(t=>({id:'local-'+t.id,key:t.url,url:t.url,tabId:t.id,config:config(t),state:'STOPPED',mode:'stopped',cycles:0})));
   return {ok:true,data:{count:selected.length,started:0,stopped:selected.length,skipped:0,results:selected.map(t=>({tabId:t.id,title:t.title,reason:'BULK_MANUAL_START',outcome:'stopped'}))}};
  }
  if(m.type==='action'){const a=mockSnapshot.agents.find(a=>a.id===m.id);a.mode=m.action==='start'||m.action==='resume'?'running':m.action==='pause'?'paused':'stopped';a.state=a.mode==='running'?'READY':a.mode==='paused'?'PAUSED':'STOPPED';a.reason=a.state==='READY'?'REVIEW_REQUIRED':'USER';return {ok:true,data:true};}
  return {ok:false,error:'Unexpected fixture request'};
 }},
 permissions:{contains:async()=>{permissionCalls++;return false;},request:async()=>{permissionCalls++;return false;}},
 storage:{local:{get:async k=>({[k]:stored[k]}),set:async d=>Object.assign(stored,d)},onChanged:{addListener:()=>{}}}
};
})();'''
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox','--allow-file-access-from-files'])
    page=browser.new_page(viewport={'width':1400,'height':1000})
    errors=[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.add_init_script(mock)
    page.goto((root/'dashboard.html').as_uri())
    page.get_by_text('Conversation profiles',exact=True).first.wait_for()
    page.locator('#profiles').click()
    assert 'Project – GitHub' in page.locator('#profileChoice').inner_text()
    assert page.locator('#profileDiscoveryPanel').is_visible()
    page.locator('#profileNewGeneral').click()
    assert page.locator('#profileGeneralHint').is_visible()
    assert not page.locator('#profileDiscoveryPanel').is_visible()
    assert not page.locator('#profileRegistrationControls').is_visible()
    assert not page.locator('#profilePrefixControls').is_visible()
    assert page.locator('#profileFields label:visible').count()==5
    page.locator('#profileFields label:visible input[type=text]').fill('Local manual fixture')
    page.locator('#profileFields textarea').fill('Review manually')
    page.locator('#profileJsonMode').click()
    assert '"kind": "general"' in page.locator('#profileJson').input_value()
    page.locator('#profileFormMode').click()
    assert page.locator('#profileFields textarea').input_value()=='Review manually'
    page.locator('#profileSave').click()
    page.wait_for_function("mockSnapshot.profiles.length===2")
    page.locator('#profileDialog').wait_for(state='hidden')
    page.locator('#profiles').click()
    page.locator('#profileChoice').select_option(label='Local manual fixture · General – no GitHub')
    saved=page.evaluate("mockSnapshot.profiles.find(p=>p.kind==='general')")
    assert saved['github']['enabled'] is False
    assert saved['defaults']['autoContinue'] is False
    assert saved['project']==saved['pattern']==''
    assert page.evaluate('permissionCalls')==0
    print('PASS: general editor, form/JSON, saved profile, and legacy project form')
    page.locator('#profileChoice').select_option('fixture-project')
    assert page.locator('#profileDiscoveryPanel').is_visible()
    assert page.locator('#profileRegistrationControls').is_visible()
    page.locator('#profileClose').click()
    page.locator('#autoAdd').click()
    page.locator('#autoProfile').select_option(saved['id'])
    page.locator('#scan').click()
    page.locator('#candidates input').first.wait_for()
    assert page.locator('#candidates input:checked').count()==0
    assert page.locator('#addSelected').is_disabled()
    page.locator('#candidates input[value="1"]').check()
    page.locator('#candidates input[value="2"]').check()
    page.locator('#addSelected').click()
    page.locator('#autoDialog').wait_for(state='hidden')
    assert page.evaluate("requests.find(m=>m.type==='bulkAdd').tabIds")==[1,2]
    assert page.evaluate('permissionCalls')==0
    assert 'Start monitoring manually' in page.locator('#notice').inner_text()
    rows=page.locator('#rows tr:has(.conversation-name)')
    rows.first.wait_for()
    assert rows.count()==2
    assert rows.first.locator('.conversation-name small').count()==0
    assert rows.first.locator('.status-details').is_hidden()
    assert 'Local monitoring – manual review' not in rows.first.inner_text()
    print('PASS: explicit selection, no GitHub permission request, correct outcome and local row labels')
    rows.first.get_by_role('button',name='Start',exact=True).click()
    rows.first.get_by_role('button',name='Prepare prompt').wait_for()
    rows.first.locator('.status-toggle').click()
    assert 'Manual review required' in rows.first.inner_text()
    details=rows.first.locator('.status-details')
    assert 'Package ID: —' in details.inner_text()
    assert 'Local / general – profile name not recorded' in details.inner_text()
    assert 'Continuation mode: Local monitoring – manual review' in details.inner_text()
    rows.first.get_by_role('button',name='Pause',exact=True).click()
    rows.first.get_by_role('button',name='Resume',exact=True).wait_for()
    rows.first.get_by_role('button',name='Resume',exact=True).click()
    rows.first.get_by_role('button',name='Stop',exact=True).click()
    print('PASS: existing manual monitoring controls and readiness presentation')
    for theme in ['light','dark','system']:
        page.locator('#theme').select_option(theme)
        page.wait_for_function("(theme)=>document.documentElement.dataset.theme===theme",arg=theme)
    page.locator('#language').select_option('sk')
    page.get_by_text('Profily konverzácií',exact=True).first.wait_for()
    page.locator('#profiles').click()
    page.locator('#profileChoice').select_option(saved['id'])
    assert 'Všeobecný – bez GitHubu' in page.locator('#profileChoice').inner_text()
    assert page.locator('#profileGeneralHint').is_visible()
    assert not page.locator('#profileDiscoveryPanel').is_visible()
    assert not errors,errors
    print('PASS: Slovak/English and light/dark/system')
    browser.close()
