"""Synthetic browser verification of advisory role preferences and local-only writes."""
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
root=Path(__file__).resolve().parents[1]
mock=r'''(() => {
window.mockSnapshot={language:'en',theme:'system',hasToken:true,history:[],profiles:[],agents:[],tabs:[]};
window.writes=[];window.requests=[];window.failWrite=false;window.failRead=false;
window.chrome={runtime:{sendMessage:async m=>{requests.push(m.type);if(m.type==='list')return {ok:true,data:structuredClone(mockSnapshot)};return {ok:false,error:'Synthetic unavailable'};}},storage:{local:{get:async k=>{if(failRead&&k==='dashboardModelPreferences')throw Error('fixture');return {[k]:JSON.parse(localStorage.getItem('mock:'+k)||'null')};},set:async d=>{if(failWrite&&'dashboardModelPreferences' in d)throw Error('fixture');writes.push(Object.keys(d));for(const [k,v] of Object.entries(d))localStorage.setItem('mock:'+k,JSON.stringify(v));}},onChanged:{addListener:fn=>window.refreshMock=()=>fn({watchdog:{}},'local')}}};
})();'''
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox','--allow-file-access-from-files'])
    page=browser.new_page(viewport={'width':1366,'height':768})
    errors=[];page.on('pageerror',lambda e: errors.append(str(e)))
    page.add_init_script(mock);page.goto((root/'dashboard.html').as_uri())
    page.locator('#settingsToggle').click()
    panel=page.locator('#modelPreferencesPanel')
    role=page.locator('#modelRole');model=page.locator('#preferredModel');reason=page.locator('#preferredReasoning')
    save=page.locator('#saveModelPreference');clear=page.locator('#clearModelPreference')
    feedback=page.locator('#modelPreferenceFeedback')
    expect(save).to_be_enabled();expect(panel.get_by_text('Not set',exact=True)).to_have_count(12)
    model.fill('Terra');reason.fill('Medium');save.click();expect(feedback).to_have_text('Preference saved locally.')
    role.fill('A02');role.press('Tab');expect(model).to_have_value('')
    model.fill('Sol');reason.fill('High');save.click();expect(feedback).to_have_text('Preference saved locally.')
    role.fill('records');role.press('Tab');model.fill('Luna');save.click()
    expect(panel.locator('tbody')).to_contain_text('RECORDS')
    page.reload();page.locator('#settingsToggle').click();expect(model).to_have_value('Terra');expect(reason).to_have_value('Medium')
    role.fill('A02');role.press('Tab');expect(reason).to_have_value('High')
    page.evaluate('failWrite=true');reason.fill('Light');save.click();expect(feedback).to_have_text('Could not save preference.')
    expect(panel.locator('tbody')).to_contain_text('High')
    page.evaluate('failWrite=false');clear.click();expect(feedback).to_have_text('Preference cleared.')
    expect(model).to_have_value('');expect(panel.locator('tbody')).to_contain_text('Terra')
    saved=page.evaluate("JSON.parse(localStorage.getItem('mock:dashboardModelPreferences'))")
    assert saved==[{'role':'A01','model':'Terra','reasoning':'Medium'},{'role':'RECORDS','model':'Luna','reasoning':''}],saved
    # UI refresh must not clobber pending unsaved input or write unrelated settings.
    role.fill('A01');role.press('Tab');reason.fill('Extra High')
    for lang in ['en','sk']:
        for theme in ['light','dark','system']:
            page.evaluate("([lang,theme])=>{Object.assign(mockSnapshot,{language:lang,theme});refreshMock()}",[lang,theme])
            page.wait_for_function("([lang,theme])=>document.documentElement.lang===lang&&document.documentElement.dataset.theme===theme",arg=[lang,theme])
            expect(reason).to_have_value('Extra High')
            for width in [1366,390]:
                page.set_viewport_size({'width':width,'height':800})
                expect(panel).to_be_visible()
                assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
                expect(panel.locator('[data-mp=usageUnknown]')).to_contain_text('unavailable' if lang=='en' else 'nedostupné')
    assert page.evaluate("writes.every(keys=>keys.every(k=>['dashboardModelPreferences','watchdogDisplayTitles'].includes(k)))")
    assert page.evaluate("requests.every(t=>['list','cloudStatus'].includes(t))")
    assert not errors,errors
    print('PASS: independent role choices, custom role, reload, clear, failed save, local-only writes, refresh, both locales, all themes, narrow layout, unavailable usage')
    browser.close()
