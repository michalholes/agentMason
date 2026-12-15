"""Native updater dashboard contract: synthetic Chrome host and GitHub fixtures."""
from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]
mock=r'''(() => {
const sha='a'.repeat(40),other='b'.repeat(40);
const approval='https://github.com/michalholes/agentMason/issues/999#issuecomment-123';
window.mockSnapshot={language:'sk',theme:'system',hasToken:false,history:[],profiles:[],agents:[],tabs:[]};
window.mockManifest={version:'0.3.14',version_name:'0.3.14 (test '+other+')',optional_permissions:['nativeMessaging']};
window.mockNativeCalls=[];window.mockReloads=0;window.mockNativeResponse={status:'ready',version:'0.3.14',commit:other,canRollback:false};window.mockNativeFail=false;
window.mockRelease=null;window.mockCatalog={schema:1,approved:null};window.mockCommit={name:'AgentMason',manifest_version:3,version:'0.3.14'};
window.mockRequests=[];window.mockOpens=[];window.mockPermission=true;window.mockDownloadFail=false;
window.approved={schema:1,approved:{version:'0.3.14',commit:sha,approval}};
let stored={};
window.chrome={
  runtime:{getManifest:()=>mockManifest,reload:()=>mockReloads++,sendNativeMessage:async(host,message)=>{mockNativeCalls.push({host,message});if(mockNativeFail)throw Error('fixture host unavailable');return structuredClone(mockNativeResponse);},sendMessage:async m=>{if(m.type==='list')return {ok:true,data:structuredClone(mockSnapshot)};throw Error('Unexpected request: '+m.type);}},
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
    assert page.evaluate('mockNativeCalls.length')==0
    assert page.locator('#versionNativePanel').is_visible()
    def click(id):
        page.locator(id).click()
        page.wait_for_function("!document.querySelector('#versionCheck').disabled")
    def status(text):
        assert text in page.locator('#versionNativeResult').inner_text(),page.locator('#versionNativeResult').inner_text()
    page.evaluate("mockCatalog=approved")
    click('#versionCheck');assert page.evaluate('mockNativeCalls.length')==0
    assert page.locator('#versionTestUpdateNative').is_visible() and page.locator('#versionTestUpdate').is_visible()
    click('#versionNativeStatus');status('zhodujú')
    assert page.evaluate('mockNativeCalls.at(-1).message.action')=='status'
    print('PASS: no automatic host requests; explicit native check and manual fallback')
    page.evaluate("mockNativeResponse={status:'filesInstalled',version:'0.3.14',commit:'a'.repeat(40),reloadRequired:true,backup:'fixture backup'}")
    click('#versionTestUpdateNative');status('Načítanie a funkčnosť ešte neoverené')
    assert page.evaluate('mockNativeCalls.at(-1).message.commit')=='a'*40
    assert page.evaluate('mockNativeCalls.at(-1).message.approval')=='https://github.com/michalholes/agentMason/issues/999#issuecomment-123'
    assert page.evaluate('mockReloads')==0 and page.locator('#versionNativeReload').is_visible()
    click('#versionCheck');assert page.locator('#versionTestUpdateNative').is_disabled()
    page.locator('#versionNativeReload').click();assert page.evaluate('mockReloads')==1
    print('PASS: explicit update and reload, no claim of loaded installation; repeat disabled until checked')
    page.evaluate("mockManifest.version_name='0.3.14 (test '+'a'.repeat(40)+')';mockNativeResponse={status:'ready',version:'0.3.14',commit:'a'.repeat(40),canRollback:true}")
    click('#versionNativeStatus');status('zhodujú')
    assert page.locator('#versionNativeRollback').is_visible()
    page.on('dialog',lambda dialog:dialog.accept())
    page.evaluate("mockNativeResponse={status:'filesRolledBack',version:'0.3.14',commit:'b'.repeat(40),reloadRequired:true}")
    click('#versionNativeRollback');status('Súbory obnovené')
    assert page.evaluate('mockNativeCalls.at(-1).message.action')=='rollback'
    print('PASS: post-reload declared build comparison and explicit rollback')
    page.evaluate("mockNativeResponse={status:'recoveryRequired',version:null,commit:null,canRollback:false,backup:'fixture backup'}")
    click('#versionNativeStatus');status('Nedokončená transakcia')
    assert page.locator('#versionNativeReload').is_hidden() and page.locator('#versionNativeRollback').is_hidden()
    page.evaluate("mockManifest.version_name='0.3.14 (test '+'b'.repeat(40)+')'")
    click('#versionCheck');assert page.locator('#versionTestUpdateNative').is_disabled()
    assert page.locator('#versionTestUpdate').is_enabled()
    print('PASS: incomplete transaction cannot trigger further native mutation or reload')
    page.evaluate("mockNativeFail=true;mockSnapshot.language='en';mockRefresh()")
    page.wait_for_function("document.documentElement.lang==='en'")
    click('#versionNativeStatus');status('Host unavailable or outcome unverified')
    assert page.locator('#versionTestUpdateNative').is_disabled()
    assert page.locator('#versionTestUpdate').is_enabled()
    page.evaluate("mockNativeFail=false;mockPermission=false")
    before=page.evaluate('mockNativeCalls.length')
    click('#versionNativeStatus');status('permission denied')
    assert page.evaluate('mockNativeCalls.length')==before
    print('PASS: host and permission errors retain ZIP fallback, no claimed success')
    assert not errors,errors
    browser.close()
