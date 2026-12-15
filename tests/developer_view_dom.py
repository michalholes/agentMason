"""Synthetic Chromium tests of dashboard-local developer presentation preference."""
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
root=Path(__file__).resolve().parents[1]
mock=r'''(() => {
const url='https://chatgpt.com/c/fictional-one';
window.mockSnapshot={language:'en',theme:'system',hasToken:true,history:[{at:1234,event:'Fixture event'}],profiles:[],agents:[{id:'a',key:url,url,tabId:1,config:{name:'Example',packageId:'EX-001',autoContinue:true,github:{repo:'fixture/example'}},state:'WAITING',mode:'running',cycles:4,diagnosticAlerts:['INACTIVITY']}],tabs:[{id:1,title:'Example EX-001',url}],pendingDiscovery:[{title:'Fixture pending',packageId:'EX-002',profileName:'Example',status:'WAITING',reason:'AWAITING_READY_STATUS'}],portableInventory:[{key:'https://chatgpt.com/c/fictional-two',url:'https://chatgpt.com/c/fictional-two',config:{name:'Inventory'}}],restoredStatistics:[{key:url,cycles:7}],githubHealth:{lastError:'Fixture error'}};
window.writes=[];window.requests=[];window.failWrite=false;
window.chrome={runtime:{sendMessage:async m=>{requests.push(m.type);if(m.type==='list')return {ok:true,data:structuredClone(mockSnapshot)};return {ok:false,error:'Synthetic unavailable'};}},storage:{local:{get:async k=>({[k]:JSON.parse(localStorage.getItem('mock:'+k)||'null')}),set:async d=>{writes.push(Object.keys(d));if(failWrite&&'dashboardDeveloperMode' in d)throw Error('fixture');for(const [k,v] of Object.entries(d))localStorage.setItem('mock:'+k,JSON.stringify(v));}},onChanged:{addListener:fn=>window.refreshMock=()=>fn({watchdog:{}},'local')}}};
})();'''
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox','--allow-file-access-from-files'])
    page=browser.new_page(viewport={'width':1366,'height':768})
    errors=[];page.on('pageerror',lambda e: errors.append(str(e)))
    page.add_init_script(mock);page.goto((root/'dashboard.html').as_uri())
    toggle=page.locator('#developerToggle')
    sections=['developerFooter','developerSections','metrics','prefixSuggestionsPanel','pendingDiscoveryPanel','portableInventoryPanel','restoredStatisticsPanel','intelligencePanel','history']
    def assert_mode(on):
        expect(toggle).to_have_attribute('aria-pressed',str(on).lower())
        for id in sections:
            if on: expect(page.locator('#'+id)).to_be_visible()
            else: expect(page.locator('#'+id)).to_be_hidden()
    expect(toggle).to_be_enabled();assert_mode(False)
    expect(page.locator('#developerPending')).to_be_visible()
    assert 'GitHub error' in toggle.get_attribute('title')
    expect(page.locator('.status-warning')).to_be_visible()
    for id in ['autoAdd','profiles','add','check','automationEnabled','bulkAgentActions','showArchive','dashboardSearch','dashboardProject','dashboardStatus','dashboardSort']:
        expect(page.locator('#'+id)).to_be_visible()
    page.locator('.status-toggle').click();expect(page.locator('.status-details')).to_be_visible()
    toggle.focus();toggle.press('Space');assert_mode(True)
    expect(toggle).to_be_focused()
    expect(page.locator('#developerPending')).to_be_hidden()
    assert page.evaluate("JSON.parse(localStorage.getItem('mock:dashboardDeveloperMode'))") is True
    assert page.evaluate("requests.every(t=>['list','cloudStatus'].includes(t))"),page.evaluate('requests')
    page.reload();expect(toggle).to_be_enabled();assert_mode(True)
    page.locator('#settingsToggle').click();expect(page.locator('#versionCheck')).to_be_visible()
    page.locator('#settingsToggle').click();assert_mode(True)
    toggle.press('Enter');assert_mode(False)
    page.reload();expect(toggle).to_be_enabled();assert_mode(False)
    print('PASS: default off, keyboard toggle, persisted on/off, settings, row warnings and details, all technical panels')
    for lang in ['en','sk']:
        for theme in ['light','dark','system']:
            page.evaluate("([lang,theme])=>{Object.assign(mockSnapshot,{language:lang,theme});refreshMock()}",[lang,theme])
            page.wait_for_function("([lang,theme])=>document.documentElement.lang===lang&&document.documentElement.dataset.theme===theme",arg=[lang,theme])
            expect(toggle).to_have_attribute('aria-label','Developer mode' if lang=='en' else 'Vývojársky režim')
            for width in [1366,390]:
                page.set_viewport_size({'width':width,'height':800})
                assert_mode(False)
                assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
                toggle.click();assert_mode(True)
                assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
                toggle.click();assert_mode(False)
    page.evaluate("Object.assign(mockSnapshot,{agents:[],tabs:[],pendingDiscovery:[],portableInventory:[],restoredStatistics:[],githubHealth:{}});refreshMock()")
    expect(page.locator('#empty')).to_be_visible()
    expect(page.locator('#developerPending')).to_be_hidden()
    toggle.click();expect(page.locator('#metrics')).to_be_visible()
    for id in ['prefixSuggestionsPanel','pendingDiscoveryPanel','portableInventoryPanel','restoredStatisticsPanel']:
        expect(page.locator('#'+id)).to_be_hidden()
    toggle.click();expect(page.locator('#empty')).to_be_visible()
    page.evaluate('failWrite=true')
    toggle.click();expect(page.locator('#notice')).to_be_visible()
    expect(toggle).to_have_attribute('aria-pressed','false')
    assert page.evaluate("writes.every(keys=>keys.every(k=>['dashboardDeveloperMode','watchdogDisplayTitles'].includes(k)))"),page.evaluate('writes')
    print('PASS: both locales, all themes, narrow layout, conditional empty panels, save failure and isolated local writes')
    assert not errors,errors
    browser.close()
