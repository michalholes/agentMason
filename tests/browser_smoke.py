"""Chromium smoke test using only intercepted mock ChatGPT pages, no live service."""
from pathlib import Path
import tempfile
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]
with sync_playwright() as p, tempfile.TemporaryDirectory() as profile:
    ctx=p.chromium.launch_persistent_context(profile,executable_path='/usr/bin/chromium',headless=False,ignore_default_args=['--disable-extensions'],args=[f'--disable-extensions-except={root}',f'--load-extension={root}','--no-sandbox'])
    sw=ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event('serviceworker',timeout=15000)
    ext=sw.url.split('/')[2]
    ctx.route('https://chatgpt.com/**',lambda route:route.fulfill(status=200,content_type='text/html',body='<html><body><button data-testid="stop-button">Stop</button><div id="prompt-textarea" contenteditable="true"></div></body></html>'))
    chat=ctx.new_page();chat.goto('https://chatgpt.com/c/mock-001');dashboard=ctx.new_page();dashboard.goto(f'chrome-extension://{ext}/dashboard.html');dashboard.wait_for_selector('#add')
    def rpc(typ,**args):
        r=dashboard.evaluate('(m)=>chrome.runtime.sendMessage(m)',{'type':typ,**args});assert r['ok'],r;return r.get('data')
    initial=rpc('list');assert len(initial['tabs'])==1,initial
    rpc('add',tabId=initial['tabs'][0]['id'],config={'name':'Smoke','delay':0});a=rpc('list')['agents'][0];aid=a['id'];rpc('action',id=aid,action='start');rpc('check');assert rpc('list')['agents'][0]['state']=='GENERATING'
    chat.locator('button').evaluate('(e)=>e.remove()');rpc('check');assert rpc('list')['agents'][0]['state']=='READY';rpc('prepare',id=aid);assert rpc('list')['agents'][0]['pending'];rpc('action',id=aid,action='sent');assert rpc('list')['agents'][0]['cycles']==1
    old_tab=a['tabId']
    chat.close();rpc('check');arch=rpc('list')['agents'][0];assert arch['archiveOrigin']=='availability' and arch['archivedAt'] and arch['id']==aid and arch['cycles']==1
    chat=ctx.new_page();chat.goto('https://chatgpt.com/c/mock-001');rpc('check');restored=rpc('list')['agents'][0];assert 'archivedAt' not in restored and restored['id']==aid and restored['tabId']!=old_tab and restored['cycles']==1 and restored['state']=='GENERATING'
    # Explicit Pause of an availability-archived temporary draft pause must
    # cancel auto-recovery, both via the archive row and the bulk control.
    for action in ['individual','bulk']:
        if chat.locator('button').count():chat.locator('button').evaluate('(e)=>e.remove()')
        chat.locator('#prompt-textarea').fill('fictional draft')
        rpc('check');assert rpc('list')['agents'][0]['reason']=='DRAFT_PRESENT'
        chat.close();rpc('check');assert rpc('list')['agents'][0]['archiveOrigin']=='availability'
        if action=='individual':
            dashboard.reload();dashboard.locator('#showArchive').check()
            pause=dashboard.get_by_role('button',name='Pause',exact=True)
            pause.wait_for();pause.click()
            dashboard.wait_for_function("async () => (await chrome.runtime.sendMessage({type:'list'})).data.agents[0].reason==='USER'")
        else:
            rpc('all',action='pause')
        assert rpc('list')['agents'][0]['reason']=='USER'
        chat=ctx.new_page();chat.goto('https://chatgpt.com/c/mock-001')
        chat.locator('button').evaluate('(e)=>e.remove()')
        rpc('check');restored=rpc('list')['agents'][0]
        assert 'archivedAt' not in restored and restored['id']==aid and restored['cycles']==1 and restored['mode']=='paused' and restored['reason']=='USER'
        if action=='individual':rpc('action',id=aid,action='resume')
    rpc('settings',language='en',theme='dark');dashboard.reload();dashboard.wait_for_function("document.documentElement.dataset.theme==='dark'");assert dashboard.locator('h2').first.inner_text()=='Tracked conversations';ctx.close()
print('PASS: extension loaded; worker, tab detection, background probe, readiness, review, cycle count, close/reopen, language and theme.')
