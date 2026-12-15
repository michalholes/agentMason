"""Synthetic Chromium dashboard checks; all extension RPCs mocked, no live Drive."""
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
root=Path(__file__).resolve().parents[1]
mock=r'''(() => {
window.requests=[];window.holdPreview=false;window.previewError=null;
window.releasePreview=null;window.cleanupRequired=false;window.cleanupPersistenceUnavailable=false;
let stored={},remembered=false,enabled=false,pending=false;
const snapshot={language:'en',theme:'dark',hasToken:false,history:[],profiles:[],agents:[],tabs:[]};
const ok=data=>({ok:true,data});
const error=error=>({ok:false,error});
const account={id:'fictional-account',email:'fictional@example.invalid'};
let connected=true;window.goOffline=()=>{connected=false;enabled=false;};
window.chrome={runtime:{sendMessage:async m=>{
  requests.push({...m});
  if(m.type==='list')return ok(structuredClone(snapshot));
  if(m.type==='settings'){Object.assign(snapshot,m);return ok(true);}
  if(m.type==='cloudStatus')return ok({configured:true,account:connected?account:null,candidate:null,remembered:connected&&remembered,localPasswordSaved:remembered,cleanupRequired:window.cleanupRequired,cleanupPersistenceUnavailable:window.cleanupPersistenceUnavailable,automatic:{enabled,status:'disabled'}});
  if(m.type==='cloudDisconnect'){window.cleanupRequired=false;window.cleanupPersistenceUnavailable=false;connected=false;enabled=false;remembered=false;return ok(true);}
  if(m.type==='cloudList')return ok([{id:'fictional-backup',name:'Fictional backup'}]);
  if(m.type==='cloudForgetPassword'){if(window.failForget)return error('Local password removal failed');remembered=false;enabled=false;pending=false;return ok(true);}
  if(m.type==='cloudExport'||m.type==='cloudSyncEnable'||m.type==='cloudSyncRun'){
    if(!m.password&&!remembered)return error('Password must contain at least 8 characters');
    if(m.remember)remembered=true;
    if(m.type==='cloudSyncEnable')enabled=true;
    return ok(m.type==='cloudExport'?{id:'fictional-backup'}:{status:'synchronized'});
  }
  if(m.type==='cloudPreview'){
    pending=false;
    if(window.holdPreview)await new Promise(r=>window.releasePreview=r);
    if(window.previewError)return error(window.previewError);
    if(!m.password&&!remembered)return error('Password must contain at least 8 characters');
    if(m.remember)remembered=true;
    pending=true;
    return ok({previewId:'fixture-preview',changes:{configuration:{added:[],updated:[],unchanged:[],preferences:{before:{language:'en',theme:'dark'},after:{language:'en',theme:'light'}}},optional:{}}});
  }
  if(m.type==='cloudCancel'){pending=false;return ok(true);}
  if(m.type==='cloudApply'){if(!pending)return error('Backup preview expired; preview again');pending=false;return ok(true);}
  return error('Unsupported fixture request');
}},permissions:{contains:async()=>true,request:async()=>true},storage:{local:{get:async k=>({[k]:stored[k]}),set:async d=>Object.assign(stored,d)},onChanged:{addListener:()=>{}}}};
})();'''
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox','--allow-file-access-from-files'])
    page=browser.new_page(viewport={'width':1400,'height':1000})
    errors=[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.add_init_script(mock)
    page.goto((root/'dashboard.html').as_uri())
    page.locator('#settingsToggle').click()
    loc=lambda name:page.locator('#'+name)
    expect(loc('cloudControls')).to_be_visible()
    expect(loc('cloudRememberPassword')).not_to_be_checked()
    expect(loc('cloudForgetPassword')).to_be_disabled()
    loc('cloudList').click()
    expect(loc('cloudRestoreFeedback')).to_have_text('Backups loaded. Select a backup.')
    loc('cloudPreview').click()
    expect(loc('cloudRestoreFeedback')).to_contain_text('Minimum eight characters')
    expect(loc('cloudApply')).to_be_disabled()
    loc('cloudRememberPassword').check()
    loc('cloudExportPassword').fill('fictional-password')
    loc('cloudExportConfirm').fill('fictional-password')
    loc('cloudExport').click()
    expect(loc('cloudExportFeedback')).to_have_text('Encrypted backup saved')
    expect(loc('cloudRememberStatus')).to_contain_text('Password saved')
    expect(loc('cloudExportPassword')).to_have_value('')
    expect(loc('cloudExportConfirm')).to_have_value('')
    assert page.evaluate("requests.find(m=>m.type==='cloudExport').remember") is True
    assert 'fictional-password' not in page.locator('body').inner_text()
    print('PASS: default off, explicit opt-in, export and password masking')
    loc('cloudPreview').click()
    expect(loc('cloudRestoreFeedback')).to_contain_text('Preview ready')
    expect(loc('cloudApply')).to_be_enabled()
    assert page.evaluate("requests.filter(m=>m.type==='cloudPreview').at(-1).password")==''
    assert page.evaluate("requests.filter(m=>m.type==='cloudApply').length")==0
    loc('cloudApply').click()
    expect(loc('cloudRestoreFeedback')).to_have_text('Backup restored')
    expect(loc('cloudApply')).to_be_disabled()
    print('PASS: saved password preview and explicit apply')
    for error,expected in [('Incorrect password or damaged encrypted backup','Incorrect password'),('Drive request failed: HTTP 503','Drive connection failed'),('Backup preview expired; preview again','Preview is no longer valid')]:
        page.evaluate('(e)=>window.previewError=e',error)
        loc('cloudPreview').click()
        expect(loc('cloudRestoreFeedback')).to_contain_text(expected)
        expect(loc('cloudApply')).to_be_disabled()
    page.evaluate('window.previewError=null;window.holdPreview=true')
    loc('cloudPreview').click()
    expect(loc('cloudRestoreFeedback')).to_contain_text('Downloading and decrypting')
    page.wait_for_function('window.releasePreview!==null')
    loc('cloudCancel').click()
    expect(loc('cloudRestoreFeedback')).to_contain_text('Preview cancelled')
    page.evaluate('window.holdPreview=false;window.releasePreview()')
    expect(loc('cloudPreview')).to_be_enabled()
    expect(loc('cloudApply')).to_be_disabled()
    expect(loc('cloudPreviewText')).to_have_text('')
    expect(loc('cloudRestoreFeedback')).to_contain_text('Preview cancelled')
    print('PASS: localized errors, progress, cancelled late preview')
    loc('cloudSyncEnable').click()
    expect(loc('cloudSyncStatus')).to_have_text('Synchronization completed')
    expect(loc('cloudSyncDisable')).to_be_enabled()
    loc('cloudRememberPassword').uncheck()
    expect(loc('cloudRememberStatus')).to_contain_text('Password removed')
    expect(loc('cloudRememberPassword')).not_to_be_checked()
    expect(loc('cloudSyncDisable')).to_be_disabled()
    loc('cloudRememberPassword').check()
    loc('cloudRestorePassword').fill('fictional-password')
    loc('cloudPreview').click()
    expect(loc('cloudRememberStatus')).to_contain_text('Password saved')
    loc('cloudForgetPassword').click()
    expect(loc('cloudRememberStatus')).to_contain_text('Password removed')
    expect(loc('cloudApply')).to_be_disabled()
    print('PASS: saved password sync and both forget controls')
    loc('language').select_option('sk')
    expect(loc('cloudForgetPassword')).to_have_text('Zabudnúť heslo')
    loc('theme').select_option('light')
    expect(page.locator('html')).to_have_attribute('data-theme','light')
    loc('theme').select_option('system')
    expect(page.locator('html')).to_have_attribute('data-theme','system')
    page.evaluate("window.previewError='Incorrect password or damaged encrypted backup'")
    loc('cloudRestorePassword').fill('incorrect-password')
    loc('cloudPreview').click()
    expect(loc('cloudRestoreFeedback')).to_contain_text('Nesprávne heslo')
    page.evaluate('window.previewError=null')
    loc('cloudRememberPassword').check()
    loc('cloudRestorePassword').fill('fictional-password')
    loc('cloudPreview').click()
    expect(loc('cloudRememberStatus')).to_contain_text('Heslo je uložené')
    page.evaluate('window.goOffline()')
    page.wait_for_function("document.getElementById('cloudControls').hidden",timeout=15000)
    expect(loc('cloudForgetPassword')).to_be_visible()
    expect(loc('cloudForgetPassword')).to_be_enabled()
    page.evaluate('window.failForget=true')
    loc('cloudForgetPassword').click()
    expect(loc('cloudRememberStatus')).to_contain_text('nepodarilo úplne odstrániť')
    expect(loc('cloudForgetPassword')).to_be_enabled()
    page.evaluate('window.failForget=false')
    loc('cloudForgetPassword').click()
    expect(loc('cloudRememberStatus')).to_contain_text('Heslo odstránené')
    expect(loc('cloudForgetPassword')).to_be_disabled()
    assert page.evaluate("requests.filter(m=>m.type==='cloudBegin').length") == 0
    print('PASS: offline forget remains visible, failure is retryable, no authorization')
    page.evaluate('window.cleanupRequired=true;window.cleanupPersistenceUnavailable=true')
    expect(loc('cloudStatus')).to_contain_text('Stav odpojenia sa nepodarilo spoľahlivo uložiť',timeout=15000)
    expect(loc('cloudDisconnect')).to_be_visible()
    expect(loc('cloudDisconnect')).to_be_enabled()
    loc('cloudDisconnect').click()
    expect(loc('cloudDisconnect')).to_be_hidden()
    expect(loc('cloudStatus')).not_to_contain_text('Stav odpojenia')
    print('PASS: incomplete disconnect warning and retry while offline')
    assert not errors,errors
    print('PASS: Slovak/English and dark/light/system themes')
    browser.close()
