"""Synthetic updates dashboard: fixed API fixtures, no real network or installation."""
from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]
mock=r'''(() => {
const sha='a'.repeat(40),other='b'.repeat(40);
const approval='https://github.com/michalholes/agentMason/issues/999#issuecomment-123';
window.mockSnapshot={language:'sk',theme:'system',hasToken:false,history:[],profiles:[],agents:[],tabs:[]};
window.mockManifest={version:'0.3.14',version_name:'0.3.14 (test '+other+')'};
window.mockRelease=null;window.mockCatalog={schema:1,approved:null};window.mockCommit={name:'AgentMason',manifest_version:3,version:'0.3.14'};
window.mockRequests=[];window.mockOpens=[];window.mockPermission=true;window.mockDownloadFail=false;
window.approved={schema:1,approved:{version:'0.3.14',commit:sha,approval}};
let stored={};
window.chrome={
  runtime:{getManifest:()=>mockManifest,sendMessage:async m=>{if(m.type==='list')return {ok:true,data:structuredClone(mockSnapshot)};throw Error('Unexpected request: '+m.type);}},
  storage:{local:{get:async k=>({[k]:stored[k]}),set:async data=>Object.assign(stored,data)},onChanged:{addListener:fn=>{window.mockRefresh=()=>fn({watchdog:{}},'local')}}},
  permissions:{contains:async()=>mockPermission,request:async()=>mockPermission},
  tabs:{create:async ({url})=>{if(mockDownloadFail)throw Error('fixture open failed');mockOpens.push(url);return {id:123};}}
};
window.fetch=async (url,options)=>{
  if(options.credentials!=='omit'||options.method!=='GET'||options.headers.Authorization||options.redirect!=='error')throw Error('Unexpected request options');
  mockRequests.push(url);
  const payload=url.endsWith('/releases/latest')?mockRelease:url.includes('/approved-test-build.json?ref=main')?mockCatalog:url.includes('/manifest.json?ref=')?mockCommit:undefined;
  if(payload===undefined)throw Error('Unexpected URL');
  if(payload===null)return {ok:false,status:404};
  if(payload===403)return {ok:false,status:403};
  return {ok:true,status:200,json:async()=>structuredClone(payload)};
};
})();'''
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox','--allow-file-access-from-files'])
    page=browser.new_page(viewport={'width':1500,'height':900})
    errors=[];page.on('pageerror',lambda e: errors.append(str(e)))
    page.add_init_script(mock);page.goto((root/'dashboard.html').as_uri())
    page.locator('#settingsToggle').click()
    page.wait_for_function("document.querySelector('#versionInstalled').textContent.includes('0.3.14')")
    assert page.evaluate('mockRequests.length')==0
    assert page.locator('#versionUpdate').is_hidden() and page.locator('#versionTestUpdate').is_hidden()
    def check():
        page.locator('#versionCheck').click()
        page.wait_for_function("!document.querySelector('#versionCheck').disabled")
    def update(id):
        page.locator(id).click()
        page.wait_for_function("!document.querySelector('#versionCheck').disabled")
    def status(id,text): assert text in page.locator(id).inner_text(),page.locator(id).inner_text()
    check();status('#versionStatus','nenájdené');status('#versionTestStatus','Žiadna schválená')
    assert page.evaluate('mockOpens.length')==0
    print('PASS: no automatic checks, no release/no approved build')
    page.evaluate("mockRelease={draft:false,prerelease:false,tag_name:'v0.4.0'};mockCatalog=approved")
    check();status('#versionStatus','Dostupná novšia');status('#versionTestStatus','iný schválený')
    assert page.locator('#versionUpdate').is_visible() and page.locator('#versionTestUpdate').is_visible()
    update('#versionTestUpdate');status('#versionFeedback','nie je nainštalovaná')
    assert page.evaluate('mockOpens.at(-1)')=='https://github.com/michalholes/agentMason/archive/'+'a'*40+'.zip'
    update('#versionUpdate')
    assert page.evaluate('mockOpens.at(-1)')=='https://github.com/michalholes/agentMason/archive/refs/tags/v0.4.0.zip'
    print('PASS: same-version different commit and stable release, separate explicit source downloads; no installed claim')
    page.evaluate("mockCatalog={schema:1,approved:null}")
    before=page.evaluate('mockOpens.length')
    update('#versionTestUpdate');status('#versionFeedback','Ponuka sa zmenila')
    assert page.evaluate('mockOpens.length')==before and page.locator('#versionTestUpdate').is_hidden()
    print('PASS: approval withdrawn after check blocks stale download')
    page.evaluate("mockCatalog=approved;mockManifest.version_name='0.3.14 (test '+'a'.repeat(40)+')';mockRelease={draft:false,prerelease:false,tag_name:'v0.3.14'}")
    check();status('#versionTestStatus','Zhodný');status('#versionStatus','Nie je dostupná')
    assert page.locator('#versionTestUpdate').is_hidden() and page.locator('#versionUpdate').is_hidden()
    page.evaluate("delete mockManifest.version_name")
    check();status('#versionTestStatus','nepoznáme');assert page.locator('#versionTestUpdate').is_visible()
    print('PASS: same exact build, current stable, unknown installed commit')
    page.evaluate("mockDownloadFail=true")
    update('#versionTestUpdate');status('#versionFeedback','nepodarilo spustiť')
    assert page.evaluate('mockOpens.length')==before
    page.evaluate("mockDownloadFail=false;mockCommit.version='0.3.15';mockRelease=403")
    check();status('#versionStatus','403');status('#versionTestStatus','mismatch')
    assert page.locator('#versionTestUpdate').is_hidden() and page.locator('#versionUpdate').is_hidden()
    page.evaluate("mockPermission=false")
    check();status('#versionStatus','permission denied');status('#versionTestStatus','permission denied')
    print('PASS: launch error, mismatched manifest, HTTP and permission failures')
    page.evaluate("mockPermission=true;mockCommit.version='0.3.14';mockRelease=null;mockCatalog=approved;mockSnapshot.language='en';mockSnapshot.theme='dark';mockRefresh()")
    page.wait_for_function("document.documentElement.lang==='en' && document.documentElement.dataset.theme==='dark'")
    check();status('#versionTestStatus','installed commit unknown')
    update('#versionTestUpdate');status('#versionFeedback','Update is not installed')
    page.locator('#versionExtensions').click()
    assert page.evaluate('mockOpens.at(-1)')=='chrome://extensions/'
    page.evaluate("mockSnapshot.language='sk';mockSnapshot.theme='light';mockRefresh()")
    page.wait_for_function("document.documentElement.lang==='sk' && document.documentElement.dataset.theme==='light'")
    status('#versionFeedback','nie je nainštalovaná')
    print('PASS: EN/SK, dark/light/system state, explicit extensions manager, feedback relocalization')
    assert not errors,errors
    browser.close()
