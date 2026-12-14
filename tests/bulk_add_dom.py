"""Synthetic Auto-add dialog outcomes; no real account or GitHub access."""
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
mock = r'''(() => {
const profile={id:'fixture-bulk',name:'Bulk fixture',project:'g-p-fixture',autoRegister:true,autoStart:true,pattern:'\\bEX-\\d{3}\\b',github:{repo:'fixture/bulk',branch:'main',path:'queue.json'}};
const row=(i,status,reason='')=>({tabId:i,key:'https://chatgpt.com/c/fixture-'+i,packageId:'EX-00'+i,role:'A0'+i,issue:String(i),status,reason,scanMapping:'fictional-scan-mapping',title:'Fictional package '+i,config:{name:'A0'+i,packageId:'EX-00'+i,github:{repo:'fixture/bulk',path:'queue.json',issue:String(i)}}});
window.scanRows=[row(1,'READY'),row(2,'WAITING'),row(3,'PARTIAL'),row(4,'CUSTOM','UNKNOWN_STATUS'),row(5,'DONE','TERMINAL'),row(6,'READY','PACKAGE_DUPLICATE')];
window.mockSnapshot={language:'en',theme:'system',hasToken:true,history:[],profiles:[profile],agents:[],tabs:[],automationEnabled:true};
window.requests=[];
window.result={count:3,started:2,stopped:1,skipped:1,results:[
 {tabId:1,packageId:'EX-001',outcome:'started',reason:'BULK_STARTED'},
 {tabId:2,packageId:'EX-002',outcome:'started',reason:'DEPENDENCIES'},
 {tabId:3,packageId:'EX-003',outcome:'stopped',reason:'ISSUE_CLOSED'},
 {tabId:4,packageId:'EX-004',outcome:'skipped',reason:'BULK_STALE_TAB'}
]};
let stored={};
window.chrome={
 runtime:{sendMessage:async m=>{
  requests.push(m);
  if(m.type==='list')return {ok:true,data:structuredClone(mockSnapshot)};
  if(m.type==='discover')return {ok:true,data:structuredClone(scanRows)};
  if(m.type==='bulkAdd')return {ok:true,data:structuredClone(result)};
  if(m.type==='settings'){Object.assign(mockSnapshot,m);return {ok:true,data:true};}
  return {ok:false,error:'Unexpected fixture request'};
 }},
 permissions:{contains:async()=>true,request:async()=>true},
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
    page.locator('#autoAdd').wait_for()
    def scan():
        page.locator('#autoAdd').click()
        page.locator('#scan').click()
        page.locator('#candidates input').first.wait_for()
    scan()
    assert page.locator('#candidates input:checked:not(:disabled)').count()==4
    assert page.locator('#candidates input:disabled').count()==2
    assert page.locator('#candidates input[value="4"]').is_checked()
    assert page.evaluate("requests.filter(x=>x.type==='bulkAdd').length")==0
    page.locator('#addSelected').click()
    page.locator('#autoDialog').wait_for(state='hidden')
    assert page.evaluate("requests.filter(x=>x.type==='bulkAdd').length")==1
    request=page.evaluate("requests.find(x=>x.type==='bulkAdd')")
    assert request['tabIds']==[1,2,3,4]
    assert request['selections'][0]['key']=='https://chatgpt.com/c/fixture-1'
    assert request['selections'][0]['config']['github']['issue']=='1'
    assert request['selections'][0]['scanMapping']=='fictional-scan-mapping'
    notice=page.locator('#notice')
    assert 'Added: 3 · Started: 2 · Added stopped: 1 · Skipped: 1' in notice.inner_text()
    assert 'EX-002: monitoring started — Unmet dependencies' in notice.inner_text()
    assert 'EX-003: stopped — Issue is closed' in notice.inner_text()
    assert 'EX-004: skipped — Tab or package identity changed' in notice.inner_text()
    print('PASS: selected identities and actual mixed start/stop/skip outcomes')
    page.evaluate("""Object.assign(mockSnapshot.profiles[0],{autoStart:false});
    result={count:1,started:0,stopped:1,skipped:0,results:[{tabId:1,packageId:'EX-001',outcome:'stopped',reason:'BULK_AUTOSTART_OFF'}]}""")
    scan()
    for i in [2,3,4]:page.locator(f'#candidates input[value="{i}"]').uncheck()
    page.locator('#addSelected').click()
    page.locator('#autoDialog').wait_for(state='hidden')
    assert 'Started: 0 · Added stopped: 1' in notice.inner_text()
    assert 'Profile auto-start is off' in notice.inner_text()
    print('PASS: disabled profile auto-start reports stopped, not started')
    page.locator('#language').select_option('sk')
    page.wait_for_function("document.documentElement.lang==='sk'")
    page.evaluate("""mockSnapshot.automationEnabled=false;mockSnapshot.profiles[0].autoStart=true;
    result={count:1,started:0,stopped:1,skipped:0,results:[{tabId:2,packageId:'EX-002',outcome:'stopped',reason:'BULK_GLOBAL_OFF'}]}""")
    scan()
    for i in [1,3,4]:page.locator(f'#candidates input[value="{i}"]').uncheck()
    page.locator('#addSelected').click()
    page.locator('#autoDialog').wait_for(state='hidden')
    assert 'Spustené: 0 · Pridané zastavené: 1' in notice.inner_text()
    assert 'Globálna automatizácia je vypnutá' in notice.inner_text()
    print('PASS: Slovak global-off outcome is explicit')
    assert not errors,errors
    browser.close()
