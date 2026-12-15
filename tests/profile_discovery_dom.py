"""Synthetic Chromium profile discovery UI; no live account or GitHub calls."""
from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]
mock=r'''(() => {
const repo={repo:'fictional/AudioExample',name:'AudioExample',branch:'trunk'};
const schema={collection:'work.items',idField:'key',statusField:'state',dependencyFields:['deps'],roleFields:['role','role_name'],preferredRoleField:'role',issueFields:['ticket'],matchedIds:['AU-005'],observedMatches:1,statuses:['READY']};
window.requests=[];window.hold=false;window.releaseRequest=null;window.permission=true;
window.mockSnapshot={language:'en',theme:'dark',hasToken:true,history:[],profiles:[],agents:[],tabs:[{id:1,title:'Resume au-005',url:'https://chatgpt.com/g/g-p-example-audio-example/c/one'}]};
let stored={};
window.chrome={runtime:{sendMessage:async m=>{
  window.requests.push(m);
  if(m.type==='list')return {ok:true,data:structuredClone(mockSnapshot)};
  if(m.type==='profileDiscovery'){
    if(window.hold){await new Promise(r=>window.releaseRequest=r);window.hold=false;}
    if(m.action==='repositories')return {ok:true,data:{repositories:[repo],more:false}};
    if(m.action==='paths')return {ok:true,data:{paths:window.twoPaths?['work/board.json','queue.json']:['work/board.json'],incomplete:!!window.incompleteTree}};
    if(m.action==='schema'){if(window.failSchema||(window.partialFailure&&m.path==='queue.json'))return {ok:false,error:'HTTP 404: Check path and access'};if(window.twoCollections)return {ok:true,data:[{...schema,collection:'packages'},{...schema,collection:'requirements'}]};return {ok:true,data:[window.ambiguousFields?{...schema,roleFields:['agent','role'],preferredRoleField:undefined,issueFields:[],statuses:['READY','CUSTOM']}:schema]};}
    if(m.action==='repository')return {ok:true,data:repo};
  }
  if(m.type==='settings'){Object.assign(mockSnapshot,m);return {ok:true,data:true};}
  if(m.type==='profileSave'){if(window.failSave)return {ok:false,error:'Fixture persistence failure'};mockSnapshot.profiles=mockSnapshot.profiles.filter(p=>p.id!==m.profile.id);mockSnapshot.profiles.push(m.profile);return {ok:true,data:true};}
  return {ok:false,error:'Unsupported fixture request'};
}},permissions:{contains:async()=>window.permission,request:async()=>window.permission},storage:{local:{get:async k=>({[k]:stored[k]}),set:async d=>Object.assign(stored,d)},onChanged:{addListener:()=>{}}}};
})();'''
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox','--allow-file-access-from-files'])
    page=browser.new_page(viewport={'width':1400,'height':1000})
    errors=[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.add_init_script(mock)
    page.goto((root/'dashboard.html').as_uri())
    page.locator('#developerToggle').click()
    page.locator('#prefixSuggestionsList button').first.wait_for()
    assert page.evaluate("requests.filter(x=>x.type==='profileDiscovery').length")==0
    page.locator('#prefixSuggestionsList button').first.click()
    assert page.locator('#profilePrefix').input_value()=='AU'
    assert page.locator('#profileFields').get_by_label('Project ID (optional)',exact=True).input_value()=='g-p-example'
    assert page.locator('#profileFields').get_by_label('Branch (empty = default)',exact=True).input_value()==''
    page.locator('#profileDiscover').click()
    page.get_by_text('Verified IDs: AU-005',exact=True).wait_for()
    assert page.get_by_role('button',name='Use proposal').count()==0
    assert page.locator('#profileFields').get_by_label('Repository',exact=True).input_value()=='fictional/AudioExample'
    assert page.locator('#profileFields').get_by_label('Branch (empty = default)',exact=True).input_value()=='trunk'
    assert page.locator('#profileFields').get_by_label('JSON path',exact=True).input_value()=='work/board.json'
    assert page.locator('#profileFields').get_by_label('ID field',exact=True).input_value()=='key'
    assert page.locator('#profileFields').get_by_label('Dependencies field',exact=True).input_value()=='deps'
    assert page.locator('#profileFields').get_by_label('Role field',exact=True).input_value()=='role'
    assert page.locator('#profileFields').get_by_label('Issue field',exact=True).input_value()=='ticket'
    assert not page.locator('#profileAutoRegister').is_checked()
    assert page.evaluate("requests.filter(x=>x.type==='profileSave').length")==0
    page.locator('#profileSave').click()
    page.wait_for_function("mockSnapshot.profiles.length===1")
    assert page.evaluate("mockSnapshot.profiles[0].github.path")=='work/board.json'
    page.locator('#profileDialog').wait_for(state='hidden')
    page.locator('#profiles').click()
    print('PASS: single-result automatic draft fill, canonical role mapping and explicit save closes dialog')
    page.locator('#profileJsonMode').click()
    original=page.locator('#profileJson').input_value()
    page.locator('#profileFormMode').click()
    assert page.locator('#profilePrefix').input_value()=='AU'
    page.locator('#profileJsonMode').click()
    assert page.locator('#profileJson').input_value()==original
    assert page.evaluate("mockSnapshot.profiles.length")==1
    print('PASS: form and advanced JSON round trip without saving')
    page.locator('#profileClose').click()
    page.evaluate("mockSnapshot.profiles=[]; window.twoPaths=true")
    page.reload(); page.evaluate('window.twoPaths=true'); page.locator('#developerToggle').click()
    page.locator('#prefixSuggestionsList button').first.wait_for()
    page.locator('#profiles').click()
    page.locator('#profileNew').click()
    assert page.locator('#profilePrefix').input_value()=='AU'
    page.locator('#profileDiscover').click()
    page.locator('#profileDiscoveryResults').get_by_text('Choose a verified configuration',exact=True).wait_for()
    assert page.get_by_role('button',name='Use proposal').count()==0
    assert page.locator('#profileFields').get_by_label('Repository',exact=True).input_value()=='fictional/AudioExample'
    assert page.locator('#profileFields').get_by_label('JSON path',exact=True).input_value()==''
    page.locator('#profileDiscoveryResults').get_by_label('Choose a verified configuration',exact=True).select_option('1')
    assert page.locator('#profileFields').get_by_label('JSON path',exact=True).input_value() in ['queue.json','work/board.json']
    print('PASS: manual New and explicit ambiguous schema selection')
    page.locator('#profileNew').click()
    page.evaluate('window.hold=true')
    page.locator('#profileDiscover').click()
    page.wait_for_function('window.releaseRequest!==null')
    page.locator('#profileDiscoveryCancel').click()
    page.evaluate('window.releaseRequest()')
    page.wait_for_timeout(200)
    assert page.locator('#profileDiscoveryStatus').inner_text()=='Discovery cancelled.'
    assert page.locator('#profileDiscoveryResults').inner_text()==''
    print('PASS: cancellation ignores stale reply')
    page.locator('#profileNew').click()
    page.evaluate('window.permission=false')
    before=page.evaluate("requests.filter(x=>x.type==='profileDiscovery').length")
    page.locator('#profileDiscover').click()
    page.get_by_text('GitHub access was not granted.',exact=True).wait_for()
    assert page.evaluate("requests.filter(x=>x.type==='profileDiscovery').length")==before
    print('PASS: denied permission makes no discovery requests')
    page.evaluate('window.permission=true; window.twoPaths=false; window.failSchema=true')
    page.locator('#profileDiscover').click()
    page.get_by_text('No compatible schema found.',exact=False).wait_for()
    page.get_by_text('Could not verify: 1',exact=True).click()
    page.get_by_text('HTTP 404: Check path and access',exact=False).wait_for()
    print('PASS: unavailable queue reports the actual error')
    page.evaluate('window.failSchema=false; window.ambiguousFields=true')
    page.locator('#profileDiscover').click()
    page.get_by_text('Statuses outside the current mapping',exact=False).wait_for()
    assert page.locator('#profileFields').get_by_label('Repository',exact=True).input_value()=='fictional/AudioExample'
    assert page.locator('#profileFields').get_by_label('JSON path',exact=True).input_value()=='work/board.json'
    assert page.locator('#profileFields').get_by_label('Role field',exact=True).input_value()==''
    page.locator('#profileFields').get_by_label('Profile name',exact=True).fill('My edited name')
    page.locator('#profileDiscoveryResults').get_by_label('Role field',exact=True).select_option('agent')
    assert page.locator('#profileFields').get_by_label('Role field',exact=True).input_value()=='agent'
    assert page.locator('#profileFields').get_by_label('Profile name',exact=True).input_value()=='My edited name'
    assert page.locator('#profileFields').get_by_label('Issue field',exact=True).input_value()==''
    assert 'Review unverified' in page.locator('#profileDiscoveryStatus').inner_text()
    assert page.get_by_text('Verified IDs: AU-005',exact=True).is_visible()
    assert page.evaluate("requests.filter(x=>x.type==='profileSave').length")==0
    print('PASS: ambiguous optional fields require choice, missing mappings remain editable')
    page.locator('#profileNew').click()
    page.evaluate('window.ambiguousFields=false')
    page.locator('#profileFields').get_by_label('Role field',exact=True).fill('custom.role')
    page.locator('#profileDiscover').click()
    page.get_by_text('Verified IDs: AU-005',exact=True).wait_for()
    assert page.locator('#profileFields').get_by_label('Role field',exact=True).input_value()=='custom.role'
    assert page.locator('#profileFields').get_by_label('JSON path',exact=True).input_value()=='work/board.json'
    print('PASS: manual mapping retained while verified fields are filled')
    page.locator('#profileNew').click()
    page.locator('#profileJsonMode').click()
    page.locator('#profileJson').fill(page.evaluate("JSON.stringify({...JSON.parse(document.querySelector('#profileJson').value),roleField:'advanced.role'})"))
    page.locator('#profileFormMode').click()
    page.locator('#profileDiscover').click()
    page.get_by_text('Verified IDs: AU-005',exact=True).wait_for()
    assert page.locator('#profileFields').get_by_label('Role field',exact=True).input_value()=='advanced.role'
    print('PASS: manual advanced JSON mapping retained')
    page.locator('#profileNew').click()
    page.evaluate('window.incompleteTree=true')
    page.locator('#profileDiscover').click()
    page.get_by_text('Results are incomplete.',exact=True).wait_for()
    assert page.locator('#profileFields').get_by_label('JSON path',exact=True).input_value()==''
    page.locator('#profileDiscoveryResults').get_by_label('Choose a verified configuration',exact=True).select_option('0')
    assert page.locator('#profileFields').get_by_label('JSON path',exact=True).input_value()=='work/board.json'
    page.evaluate('window.incompleteTree=false')
    print('PASS: incomplete discovery disclosed; explicit schema selection fills draft')
    page.locator('#profileNew').click()
    page.evaluate('window.twoPaths=true; window.partialFailure=true')
    page.locator('#profileDiscover').click()
    page.get_by_text('Results are incomplete.',exact=True).wait_for()
    assert page.get_by_text('Could not verify: 1',exact=True).is_visible()
    assert page.locator('#profileFields').get_by_label('JSON path',exact=True).input_value()==''
    selector=page.locator('#profileDiscoveryResults').get_by_label('Choose a verified configuration',exact=True)
    assert selector.is_visible()
    assert selector.input_value()==''
    selector.select_option('0')
    assert page.locator('#profileFields').get_by_label('JSON path',exact=True).input_value()=='work/board.json'
    page.evaluate('window.twoPaths=false; window.partialFailure=false')
    print('PASS: partial read failure prevents unique-result automatic fill')
    page.locator('#profileNew').click()
    page.evaluate('window.twoCollections=true')
    page.locator('#profileDiscover').click()
    selector=page.locator('#profileDiscoveryResults').get_by_label('Choose a verified configuration',exact=True)
    selector.wait_for()
    assert page.locator('#profileFields').get_by_label('JSON path',exact=True).input_value()=='work/board.json'
    assert page.locator('#profileFields').get_by_label('JSON collection path (dots)',exact=True).input_value()==''
    confirmations=[]
    def dismiss_manual(dialog):
        confirmations.append(dialog.message)
        dialog.dismiss()
    page.on('dialog',dismiss_manual)
    before=page.evaluate("requests.filter(x=>x.type==='profileSave').length")
    page.locator('#profileSave').click()
    assert page.locator('#profileDialog').is_visible()
    assert len(confirmations)==1 and 'empty collection means the JSON root' in confirmations[0]
    assert page.evaluate("requests.filter(x=>x.type==='profileSave').length")==before
    # Mode switching must not silently resolve an ambiguous schema.
    page.locator('#profileJsonMode').click()
    page.locator('#profileFormMode').click()
    page.locator('#profileSave').click()
    assert page.locator('#profileDialog').is_visible()
    assert len(confirmations)==2
    assert page.evaluate("requests.filter(x=>x.type==='profileSave').length")==before
    page.remove_listener('dialog',dismiss_manual)
    # Explicit manual resolution remains possible.
    page.locator('#profileFields').get_by_label('JSON collection path (dots)',exact=True).fill('manual.collection')
    def accept_manual(dialog):
        confirmations.append(dialog.message)
        dialog.accept()
    page.once('dialog',accept_manual)
    page.locator('#profileSave').click()
    page.wait_for_function("mockSnapshot.profiles.some(x=>x.github.collection==='manual.collection')")
    page.locator('#profileDialog').wait_for(state='hidden')
    assert len(confirmations)==3
    print('PASS: unresolved collection cannot silently save as root; explicit manual mapping can save')
    page.reload(); page.evaluate('window.twoCollections=true'); page.locator('#developerToggle').click()
    page.locator('#prefixSuggestionsList button').first.wait_for()
    page.locator('#profiles').click()
    page.locator('#profileNew').click()
    page.locator('#profileDiscover').click()
    selector=page.locator('#profileDiscoveryResults').get_by_label('Choose a verified configuration',exact=True)
    selector.wait_for()
    selector.select_option('1')
    page.locator('#profileSave').click()
    page.wait_for_function("mockSnapshot.profiles.some(x=>x.github.collection==='requirements')")
    page.locator('#profileDialog').wait_for(state='hidden')
    page.evaluate('window.twoCollections=false')
    print('PASS: explicitly selected collection saves without extra confirmation')
    page.reload(); page.locator('#developerToggle').click()
    page.locator('#prefixSuggestionsList button').first.wait_for()
    page.locator('#profiles').click()
    page.locator('#profileNew').click()
    page.evaluate('window.hold=true; window.releaseRequest=null')
    page.locator('#profileDiscover').click()
    page.wait_for_function('window.releaseRequest!==null')
    page.locator('#profileFields').get_by_label('Profile name',exact=True).fill('Edited fixture')
    page.evaluate('window.releaseRequest()')
    page.wait_for_timeout(200)
    assert page.locator('#profileDiscoveryResults').inner_text()==''
    assert page.locator('#profileFields').get_by_label('Profile name',exact=True).input_value()=='Edited fixture'
    print('PASS: changed draft invalidates delayed result')
    page.locator('#profileClose').click()
    page.locator('#language').select_option('sk')
    page.wait_for_function("document.documentElement.lang==='sk'")
    page.locator('#theme').select_option('light')
    page.wait_for_function("document.documentElement.dataset.theme==='light'")
    page.locator('#profiles').click()
    page.locator('#profileNew').click()
    assert page.locator('#profileDiscover').inner_text()=='Vyhľadať na GitHube'
    page.locator('#profileClose').click()
    page.locator('#theme').select_option('system')
    page.wait_for_function("document.documentElement.dataset.theme==='system'")
    print('PASS: Slovak labels and light/system/dark themes')
    # Test the save lifecycle in both languages, including unsaved edits.
    for lang in ['en','sk']:
        page.locator('#language').select_option(lang)
        page.wait_for_function("(lang)=>document.documentElement.lang===lang",arg=lang)
        page.locator('#profiles').click()
        page.locator('#profileNewGeneral').click()
        name=page.locator('#profileFields label:visible input[type=text]')
        name.fill('')
        before=page.evaluate("requests.filter(x=>x.type==='profileSave').length")
        page.locator('#profileSave').click()
        assert page.locator('#profileDialog').is_visible()
        assert 'Profile name required' in page.locator('#profileError').inner_text()
        assert name.input_value()==''
        assert page.evaluate("requests.filter(x=>x.type==='profileSave').length")==before
        name.fill('Save fixture '+lang)
        page.locator('#profileFields textarea').fill('Retained draft')
        page.evaluate('window.failSave=true')
        page.locator('#profileSave').click()
        page.get_by_text('Fixture persistence failure',exact=True).wait_for()
        assert page.locator('#profileDialog').is_visible()
        assert name.input_value()=='Save fixture '+lang
        assert page.locator('#profileFields textarea').input_value()=='Retained draft'
        page.evaluate('window.failSave=false')
        page.locator('#profileSave').click()
        page.locator('#profileDialog').wait_for(state='hidden')
        page.wait_for_function("(lang)=>mockSnapshot.profiles.some(p=>p.name==='Save fixture '+lang)",arg=lang)
        page.locator('#autoAdd').click()
        assert 'Save fixture '+lang in page.locator('#autoProfile').inner_text()
        page.locator('#autoClose').click()
        # Ambiguous discovery prompts must not save or close if dismissed.
        page.locator('#profiles').click()
        page.locator('#profileNew').click()
        page.evaluate('window.twoCollections=true')
        page.locator('#profileDiscover').click()
        page.locator('#profileDiscoveryResults select').first.wait_for()
        name=page.locator('#profileFields input').first
        draft=page.locator('#profileFields').inner_text()
        before=page.evaluate("requests.filter(x=>x.type==='profileSave').length")
        page.once('dialog',lambda dialog:dialog.dismiss())
        page.locator('#profileSave').click()
        assert page.locator('#profileDialog').is_visible()
        assert page.locator('#profileFields').inner_text()==draft
        assert page.evaluate("requests.filter(x=>x.type==='profileSave').length")==before
        page.locator('#profileClose').click()
        page.evaluate('window.twoCollections=false')
    print('PASS: save closes and refreshes; validation, persistence failure and cancelled confirmation stay open in SK/EN')
    assert not errors,errors
    browser.close()
