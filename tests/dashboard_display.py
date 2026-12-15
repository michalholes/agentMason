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
    assert conversation_rows.locator('.conversation-name small').count()==0
    assert conversation_rows.locator('.status-toggle').count()==2
    assert conversation_rows.locator('.status-details:visible').count()==0
    print('PASS: title-only rows and a single collapsed disclosure per row')
    # Default normal mode hides technical sections; legacy layout assertions below run in developer mode.
    developer=page.locator('#developerToggle')
    assert developer.get_attribute('aria-pressed')=='false'
    assert page.locator('#metrics').is_hidden()
    developer.click()
    assert page.locator('#metrics').is_visible()
    # Primary view is useful without opening settings or scrolling.
    for width,height in [(1280,720),(1366,768),(1500,900)]:
        page.set_viewport_size({'width':width,'height':height})
        assert conversation_rows.first.bounding_box()['y']+conversation_rows.first.bounding_box()['height'] < height
        assert page.locator('#metrics').bounding_box()['y'] >= page.locator('#conversationPanel').bounding_box()['y']+page.locator('#conversationPanel').bounding_box()['height']
    assert page.locator('#metrics strong').all_text_contents()==['2','1','0','0']
    assert page.locator('#settingsView').is_hidden()
    for control in ['diagnosticForm','soundForm','configurationExport','configurationImport','encryptedBackupExport','cloudPanel','versionCheck','token','saveToken']:
        assert page.locator('#'+control).is_hidden(),control
    for control in ['autoAdd','profiles','add','check','automationEnabled','bulkAgentActions','showArchive','dashboardSearch','dashboardProject','dashboardStatus','dashboardSort']:
        assert page.locator('#'+control).is_visible(),control
    toggle=page.locator('#settingsToggle')
    toggle.focus();toggle.press('Enter')
    assert toggle.get_attribute('aria-expanded')=='true'
    assert page.locator('#settingsHeading').evaluate('(el)=>el===document.activeElement')
    assert page.locator('#conversationView').is_hidden()
    for control in ['diagnosticForm','soundForm','configurationExport','configurationImport','encryptedBackupExport','cloudPanel','versionCheck','token','saveToken']:
        assert page.locator('#'+control).is_visible(),control
    toggle.focus();toggle.press('Space')
    assert toggle.get_attribute('aria-expanded')=='false'
    assert toggle.evaluate('(el)=>el===document.activeElement')
    assert conversation_rows.first.is_visible()
    print('PASS: conversation-first desktop layout, metrics order and settings keyboard navigation')

    first, second = conversation_rows.nth(0), conversation_rows.nth(1)
    first_toggle = first.locator('.status-toggle')
    second_toggle = second.locator('.status-toggle')
    assert first_toggle.get_attribute('aria-expanded')=='false'
    assert second_toggle.get_attribute('aria-expanded')=='false'
    assert first.locator('.status-details').is_hidden()
    assert second.locator('.status-details').is_hidden()
    assert 'Podrobnosti konverzácie a stavu' in first_toggle.get_attribute('aria-label')
    assert first_toggle.get_attribute('aria-controls')==first.locator('.status-details').get_attribute('id')
    assert first.locator('.status-details').get_attribute('id')!=second.locator('.status-details').get_attribute('id')
    first_toggle.focus()
    first_toggle.press('Space')
    assert first.locator('.status-details').is_visible()
    assert second.locator('.status-details').is_hidden()
    for expected in ['Identita konverzácie','Identifikátor balíka: EX-085','Rola / vlastné označenie: A03','Profil: Example Alpha','Režim pokračovania: AW_CONTINUE','Diagnostika stavu']:
        assert expected in first.locator('.status-details').inner_text(),expected
    assert first.locator('.conversation-name').inner_text()=='Dokončenie EX-085'
    page.evaluate("Object.assign(mockSnapshot.agents[0],{lastGithubSuccess:123456,diagnostics:{lastSuccessfulCheck:123456},diagnosticAlerts:['INACTIVITY']}); mockSnapshot.agents[0].config.github.enabled=true; mockRefresh()")
    first.locator('.status-warning').wait_for()
    assert first_toggle.get_attribute('aria-expanded')=='true'
    assert first_toggle.evaluate('(el)=>el===document.activeElement')
    assert 'Neaktivita' in first.locator('.status-details').inner_text()
    assert 'Posledná úspešná kontrola GitHubu' in first.locator('.status-details').inner_text()
    first_toggle.press('Enter')
    assert first.locator('.status-details').is_hidden()
    assert first.locator('.status-warning').is_visible()
    first_toggle.click()
    page.locator('#dashboardSearch').fill('QA-004')
    assert conversation_rows.count()==1
    assert page.locator('#metrics strong').all_text_contents()==['2','1','0','0']
    toggle.click(); toggle.click()
    assert page.locator('#dashboardSearch').input_value()=='QA-004'
    assert conversation_rows.count()==1
    assert conversation_rows.first.locator('.status-details').is_hidden()
    page.locator('#dashboardReset').click()
    assert first.locator('.status-details').is_visible()
    assert second.locator('.status-details').is_hidden()
    page.locator('#dashboardSort').select_option('name-asc')
    assert conversation_rows.filter(has_text='EX-085').locator('.status-details').is_visible()
    assert conversation_rows.filter(has_text='QA-004').locator('.status-details').is_hidden()
    page.locator('#dashboardReset').click()
    first_toggle.click()
    print('PASS: compact defaults, distinct disclosure IDs, keyboard, warning, refresh focus, search and sort retention')

    page.evaluate("mockSnapshot.tabs[0].title='Nový názov EX-085'; mockRefresh()")
    page.get_by_text('Nový názov EX-085',exact=True).wait_for()
    print('PASS: title changes on refresh')
    page.evaluate('mockSnapshot.tabs.shift(); mockRefresh()')
    page.wait_for_timeout(300)
    assert conversation_rows.locator('.conversation-name strong').first.inner_text()=='Nový názov EX-085'
    assert '11' in conversation_rows.first.inner_text()
    print('PASS: closed tab retains title and cycles')
    page.evaluate("mockSnapshot.language='en'; mockRefresh()")
    page.locator('table:has(#rows)').get_by_text('Conversation',exact=True).wait_for()
    for expected in ['Conversation identity','Package ID: EX-085','Role / custom label: A03','Profile: Example Alpha','Continuation mode: AW_CONTINUE','Status diagnostics']:
        # Check translated content without changing disclosure state.
        assert expected in first.locator('.status-details').text_content(),expected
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
    assert page.locator('#metrics strong').all_text_contents()==['1','1','0','0']
    assert page.locator('#soundGithub').is_checked()
    assert not page.locator('#soundTab').is_checked()
    assert page.locator('#soundMonitoring').is_checked()
    page.locator('#showArchive').check()
    assert conversation_rows.count()==1
    assert 'QA-004' in conversation_rows.first.inner_text()
    assert page.locator('#metrics strong').all_text_contents()==['1','1','0','0']
    assert 'Obnoviť z archívu' in conversation_rows.first.inner_text()
    archived_row=conversation_rows.first
    assert archived_row.locator('.status-details').is_hidden()
    archived_row.locator('.status-toggle').click()
    assert 'Archivované:' in archived_row.locator('.status-details').inner_text()
    page.evaluate("Object.assign(mockSnapshot.agents[1],{archiveOrigin:'availability',mode:'running',state:'WAITING',reason:'DRAFT_PRESENT',diagnosticAlerts:['TAB_UNAVAILABLE']}); mockRefresh()")
    archived_row.get_by_text('Automaticky archivované – karta nedostupná:',exact=False).wait_for()
    assert 'Stav pred archiváciou: Čaká' in archived_row.locator('.status-details').inner_text()
    assert archived_row.locator('.status-warning').is_visible()
    assert archived_row.get_by_role('button',name='Pause',exact=True).is_enabled()
    archived_row.locator('.status-toggle').click()
    assert archived_row.locator('.status-details').is_hidden()
    assert archived_row.locator('.status-warning').is_visible()
    print('PASS: manual and availability archive disclosures, origin, underlying state and actions')
    assert not page.locator('#bulkAgentActions').is_visible()
    page.locator('#showArchive').uncheck()
    assert 'EX-085' in conversation_rows.first.inner_text()
    print('PASS: search, project and status filters, refresh retention, archive view and sound preferences')
    page.evaluate("Object.assign(mockSnapshot.agents[0],{mode:'paused',state:'PAUSED',reason:'DRAFT_PRESENT',draftObservationLabel:'DRAFT_PRESENT'}); mockRefresh()")
    conversation_rows.first.locator('.status-toggle').click()
    page.get_by_text('Rozpracovaný text – dočasné pozastavenie',exact=True).wait_for()
    page.evaluate("mockSnapshot.agents[0].draftObservationLabel='DRAFT_OBSERVATION_CLEARED'; mockRefresh()")
    page.get_by_text('Rozpracovaný text už nie je prítomný. Čaká na obnovenie sledovania podľa existujúcich kontrol.',exact=True).wait_for()
    assert conversation_rows.first.get_by_role('button',name='Resume',exact=True).is_enabled()
    assert page.locator('#metrics strong').all_text_contents()==['1','0','0','1']
    assert conversation_rows.first.get_by_role('button',name='Pause',exact=True).is_enabled()
    assert conversation_rows.first.get_by_role('button',name='Start',exact=True).is_disabled()
    for lang in ['en','sk']:
        for theme in ['light','dark','system']:
            page.evaluate("([lang,theme])=>{mockSnapshot.language=lang; mockSnapshot.theme=theme; mockRefresh()}",[lang,theme])
            page.wait_for_function("([lang,theme])=>document.documentElement.lang===lang&&document.documentElement.dataset.theme===theme",arg=[lang,theme])
            assert '12' in conversation_rows.first.inner_text()
            toggle.click()
            assert page.locator('#settingsView').is_visible()
            assert toggle.inner_text().endswith('Back to conversations' if lang=='en' else 'Späť na konverzácie')
            toggle.click()
            assert toggle.inner_text().endswith('Settings' if lang=='en' else 'Nastavenia')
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
    # A mere artifact observation is not an actionable diagnostic.
    page.evaluate("Object.assign(mockSnapshot.agents[0],{reason:'',diagnosticAlerts:[],responseDiagnosticLabels:['RESPONSE_ARTIFACT_OBSERVED']}); mockRefresh()")
    page.get_by_text('Downloadable artifact indicator detected (not proof of completion).',exact=True).wait_for()
    assert conversation_rows.first.locator('.status-warning').count()==0
    page.evaluate("Object.assign(mockSnapshot.agents[0],{mode:'stopped',state:'STOPPED',reason:'GH_STOP',githubState:{status:'DONE'},responseDiagnosticLabels:[]}); mockRefresh()")
    page.get_by_text('Watching for GitHub reopening',exact=True).wait_for()
    assert 'GitHub: DONE' in conversation_rows.first.locator('.status-details').inner_text()
    page.set_viewport_size({'width':390,'height':844})
    assert conversation_rows.first.locator('.status-toggle').is_visible()
    assert conversation_rows.first.locator('.status-details').is_visible()
    assert conversation_rows.first.get_by_role('button',name='Start',exact=True).is_enabled()
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    toggle.click()
    assert page.locator('#settingsView').is_visible()
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    toggle.click()
    print('PASS: GitHub reopening detail, artifact-only observation and narrow viewport')
    page.evaluate("mockSnapshot.agents[0].config.name=''; mockSnapshot.agents[0].config.packageId=''; mockSnapshot.agents[0].config.github.repo='fixture/unmatched'; mockSnapshot.agents[0].config.autoContinue=false; mockSnapshot.agents[0].url='https://chatgpt.com/c/one'; mockRefresh()")
    page.get_by_text('Profile: Unassigned or ambiguous',exact=True).wait_for()
    details=conversation_rows.first.locator('.status-details')
    assert 'Package ID: —' in details.inner_text()
    assert 'Role / custom label: —' in details.inner_text()
    assert 'Continuation mode: Manual mode' in details.inner_text()
    assert conversation_rows.first.locator('.conversation-name').inner_text()=='Nový názov EX-085'
    print('PASS: missing identity fields and unassigned manual-mode profile')
    # Status localization must not alter the filter value or the stored state.
    page.evaluate("Object.assign(mockSnapshot.agents[0],{state:'AWAITING_GENERATION',mode:'running',reason:'NO_NEW_ACTIVITY'}); mockRefresh()")
    status_filter=page.locator('#dashboardStatus')
    awaiting_option=status_filter.locator('option[value="AWAITING_GENERATION"]')
    for lang,label in [('en','Waiting for a new response'),('sk','Čaká na novú odpoveď')]:
        page.evaluate("(lang)=>{mockSnapshot.language=lang; mockRefresh()}",lang)
        conversation_rows.first.locator('.status-summary').get_by_text(label,exact=True).wait_for()
        assert awaiting_option.inner_text()==label
        status_filter.select_option('AWAITING_GENERATION')
        assert conversation_rows.count()==1
        assert status_filter.input_value()=='AWAITING_GENERATION'
        assert page.evaluate('mockSnapshot.agents[0].state')=='AWAITING_GENERATION'
        assert page.evaluate('mockSnapshot.agents[0].reason')=='NO_NEW_ACTIVITY'
    page.locator('#dashboardReset').click()
    page.evaluate("mockSnapshot.agents[0].archivedAt=1234; mockRefresh()")
    page.wait_for_function("document.querySelector('#archiveCount').textContent.includes('2')")
    page.locator('#showArchive').check()
    status_filter.select_option('AWAITING_GENERATION')
    assert conversation_rows.count()==1
    archived_details=conversation_rows.first.locator('.status-details')
    if archived_details.is_hidden():
        conversation_rows.first.locator('.status-toggle').click()
    assert 'Stav pred archiváciou: Čaká na novú odpoveď' in archived_details.inner_text()
    page.evaluate("mockSnapshot.language='en'; mockRefresh()")
    archived_details.get_by_text('Underlying status: Waiting for a new response',exact=True).wait_for()
    assert status_filter.input_value()=='AWAITING_GENERATION'
    print('PASS: AWAITING_GENERATION localized row, filter and archived underlying status; unchanged state and reason')
    assert not errors, errors
    browser.close()
