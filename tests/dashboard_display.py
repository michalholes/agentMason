"""Read-only dashboard rendering test, using mocked Chrome list and local files."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import json
root = Path(__file__).resolve().parents[1]
mock = r'''(() => {
const url = (project, slug, id) => `https://chatgpt.com/g/${project}-${slug}/c/${id}`;
const q=url('g-p-abc','example-alpha','one'), m=url('g-p-def','example-beta','two');
const config = (name,packageId,repo) => ({name,packageId,autoContinue:true,github:{repo}});
window.mockSnapshot={language:'sk',theme:'system',hasToken:true,history:[],profiles:[{name:'Example Alpha',project:'g-p-abc',github:{repo:'fixture/alpha'}},{name:'Example Beta',project:'g-p-def',github:{repo:'fixture/beta'}}],agents:[{id:'a',key:'https://chatgpt.com/c/one',url:q,tabId:1,config:config('A03','EX-085','fixture/alpha'),state:'WAITING',mode:'running',cycles:11},{id:'b',key:'https://chatgpt.com/c/two',url:m,tabId:2,config:config('A04','QA-004','fixture/beta'),state:'STOPPED',mode:'stopped',cycles:1}],tabs:[{id:1,title:'Dokončenie EX-085',url:q},{id:2,title:'Prevzatie QA-004',url:m}]};
let stored={}; window.mockRefresh=null;
window.chrome={runtime:{sendMessage:async m=>{if(m.type!=='list')throw Error('Unexpected non-read-only request');return {ok:true,data:structuredClone(window.mockSnapshot)}}},storage:{local:{get:async k=>({[k]:stored[k]}),set:async data=>Object.assign(stored,data)},onChanged:{addListener:fn=>{window.mockRefresh=()=>fn({watchdog:{}},'local')}}}};
})();'''
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox','--allow-file-access-from-files'])
    page=browser.new_page(viewport={'width':1500,'height':900})
    errors=[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.add_init_script(mock)
    page.goto((root/'dashboard.html').as_uri())
    conversation_rows = page.locator('#rows tr:has(.conversation-name)')
    conversation_rows.first.wait_for()
    assert conversation_rows.locator('.conversation-name strong').all_text_contents()==['Dokončenie EX-085','Prevzatie QA-004']
    assert conversation_rows.locator('.conversation-name small:first-of-type').all_text_contents()==['EX-085 · A03 · Example Alpha','QA-004 · A04 · Example Beta']
    print('PASS: titles and project/role/package metadata rendered in two separate rows')
    page.evaluate("mockSnapshot.tabs[0].title='Nový názov EX-085'; mockRefresh()")
    page.get_by_text('Nový názov EX-085',exact=True).wait_for()
    print('PASS: title changes on refresh')
    page.evaluate('mockSnapshot.tabs.shift(); mockRefresh()')
    page.wait_for_timeout(300)
    assert conversation_rows.locator('.conversation-name strong').first.inner_text()=='Nový názov EX-085'
    assert '11' in conversation_rows.first.inner_text()
    print('PASS: closed tab retains title and cycles')
    page.evaluate("mockSnapshot.language='en'; mockRefresh()")
    page.locator('table:has(#rows)').get_by_text('Conversation / package',exact=True).wait_for()
    print('PASS: English localization')
    page.evaluate("mockSnapshot.pendingDiscovery=[{title:'Fixture waiting',packageId:'EX-099',profileName:'Example Alpha',status:'WAITING',reason:'AWAITING_READY_STATUS'}]; mockSnapshot.pendingDiscoveryCheckedAt=1234; mockRefresh()")
    page.get_by_text('Fixture waiting',exact=True).wait_for()
    assert page.locator('#pendingDiscoveryPanel').is_visible()
    assert 'WAITING' in page.locator('#pendingDiscoveryRows').inner_text()
    assert 'Waiting for an explicit auto-start status' in page.locator('#pendingDiscoveryRows').inner_text()
    assert conversation_rows.count()==2
    page.evaluate("mockSnapshot.language='sk'; mockRefresh()")
    page.get_by_text('Čaká na stav povoľujúci automatický štart',exact=True).wait_for()
    page.evaluate('mockSnapshot.pendingDiscovery=[]; mockRefresh()')
    page.locator('#pendingDiscoveryPanel').wait_for(state='hidden')
    print('PASS: pending discovery display in English and Slovak, separate from tracked rows')
    page.locator('#dashboardSearch').fill('novy nazov ex-085')
    assert conversation_rows.count()==1
    page.evaluate("mockSnapshot.agents[0].cycles=12; mockRefresh()")
    page.wait_for_function("document.querySelector('#dashboardMatchCount').textContent.includes('1 / 2')")
    assert page.locator('#dashboardSearch').input_value()=='novy nazov ex-085'
    page.locator('#dashboardReset').click()
    page.locator('#dashboardProject').select_option('profile:1')
    assert conversation_rows.count()==1
    assert 'QA-004' in conversation_rows.first.inner_text()
    page.locator('#dashboardReset').click()
    page.locator('#dashboardStatus').select_option('WAITING')
    assert conversation_rows.count()==1
    page.locator('#dashboardReset').click()
    page.evaluate("mockSnapshot.agents[1].archivedAt=1234; mockSnapshot.agents[1].reason='ARCHIVED'; mockSnapshot.soundSettings={github:true,tab:false,monitoring:true}; mockRefresh()")
    page.wait_for_function("document.querySelector('#archiveCount').textContent.includes('1')")
    assert conversation_rows.count()==1
    assert page.locator('#soundGithub').is_checked()
    assert not page.locator('#soundTab').is_checked()
    assert page.locator('#soundMonitoring').is_checked()
    page.locator('#showArchive').check()
    assert conversation_rows.count()==1
    assert 'QA-004' in conversation_rows.first.inner_text()
    assert 'Obnoviť z archívu' in conversation_rows.first.inner_text()
    assert not page.locator('#bulkAgentActions').is_visible()
    page.locator('#showArchive').uncheck()
    assert 'EX-085' in conversation_rows.first.inner_text()
    print('PASS: search, project and status filters, refresh retention, archive view and sound preferences')
    page.evaluate("Object.assign(mockSnapshot.agents[0],{mode:'paused',state:'PAUSED',reason:'DRAFT_PRESENT',draftObservationLabel:'DRAFT_PRESENT'}); mockRefresh()")
    page.get_by_text('Rozpracovaný text – dočasné pozastavenie',exact=True).wait_for()
    page.evaluate("mockSnapshot.agents[0].draftObservationLabel='DRAFT_OBSERVATION_CLEARED'; mockRefresh()")
    page.get_by_text('Rozpracovaný text už nie je prítomný. Čaká na obnovenie sledovania podľa existujúcich kontrol.',exact=True).wait_for()
    assert conversation_rows.first.get_by_role('button',name='Resume',exact=True).is_enabled()
    assert conversation_rows.first.get_by_role('button',name='Pause',exact=True).is_enabled()
    assert conversation_rows.first.get_by_role('button',name='Start',exact=True).is_disabled()
    for lang in ['en','sk']:
        for theme in ['light','dark','system']:
            page.evaluate("([lang,theme])=>{mockSnapshot.language=lang; mockSnapshot.theme=theme; mockRefresh()}",[lang,theme])
            page.wait_for_function("([lang,theme])=>document.documentElement.lang===lang&&document.documentElement.dataset.theme===theme",arg=[lang,theme])
            assert '12' in conversation_rows.first.inner_text()
            assert conversation_rows.first.get_by_role('button',name='Resume',exact=True).is_enabled()
    page.evaluate("mockSnapshot.language='en'; mockSnapshot.agents[0].draftObservationLabel='DRAFT_OBSERVATION_UNVERIFIED'; mockRefresh()")
    page.get_by_text('Draft status could not be verified. Status monitoring continues.',exact=True).wait_for()
    page.evaluate("mockSnapshot.agents[0].draftObservationLabel='DRAFT_OBSERVATION_ALERT'; mockRefresh()")
    page.get_by_text('An alert or dialog was detected. Review the conversation; draft status is unverified.',exact=True).wait_for()
    page.evaluate("Object.assign(mockSnapshot.agents[0],{mode:'running',state:'CHECKING',reason:'DRAFT_RECOVERED',draftObservationLabel:null}); mockRefresh()")
    page.get_by_text('Draft cleared – monitoring restored',exact=True).wait_for()
    assert conversation_rows.first.get_by_role('button',name='Resume',exact=True).is_disabled()
    page.evaluate("Object.assign(mockSnapshot.agents[0],{mode:'paused',state:'PAUSED',reason:'UI_ALERT',draftObservationLabel:null}); mockRefresh()")
    page.get_by_text('Alert or confirmation dialog – user review required; not a timeout.',exact=True).wait_for()
    page.evaluate("mockSnapshot.language='sk'; mockRefresh()")
    page.get_by_text('Upozornenie alebo potvrdzovací dialóg – vyžaduje kontrolu používateľom; nejde o časový limit.',exact=True).wait_for()
    print('PASS: draft diagnostics refresh without resume; both locales and all themes; distinct unresolved alert')
    page.evaluate("Object.assign(mockSnapshot.agents[0],{mode:'running',state:'WAITING',reason:'SIGNAL_RESPONSE_BODY_MISSING',responseDiagnosticLabels:['RESPONSE_ARTIFACT_OBSERVED','RESPONSE_BODY_UNVERIFIED','RESPONSE_REVIEW_REQUIRED']}); mockRefresh()")
    page.get_by_text('Rozpoznaný prvok prílohy na stiahnutie (nie dôkaz dokončenia).',exact=True).wait_for()
    page.get_by_text('Telo odpovede sa nepodarilo overiť.',exact=True).wait_for()
    page.get_by_text('Skontrolujte odpoveď v konverzácii; stav nie je overený.',exact=True).wait_for()
    page.evaluate("mockSnapshot.language='en'; mockRefresh()")
    page.get_by_text('Downloadable artifact indicator detected (not proof of completion).',exact=True).wait_for()
    page.get_by_text('Response body could not be verified.',exact=True).wait_for()
    page.get_by_text('Review the response in the conversation; its status is unverified.',exact=True).wait_for()
    page.evaluate("mockSnapshot.agents[0].responseDiagnosticLabels=['RESPONSE_OBSERVATION_UNKNOWN','RESPONSE_REVIEW_REQUIRED']; mockRefresh()")
    page.get_by_text('Response structure unverified.',exact=True).wait_for()
    assert page.get_by_text('Downloadable artifact indicator detected (not proof of completion).',exact=True).count()==0
    print('PASS: artifact presence, missing body and unknown observation in both locales')
    assert not errors, errors
    browser.close()
