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
    chat.close();rpc('check');assert rpc('list')['agents'][0]['state']=='MISSING';chat=ctx.new_page();chat.goto('https://chatgpt.com/c/mock-001');rpc('check');assert rpc('list')['agents'][0]['state']=='GENERATING';rpc('action',id=aid,action='pause');assert rpc('list')['agents'][0]['mode']=='paused'
    rpc('settings',language='en',theme='dark');dashboard.reload();dashboard.wait_for_function("document.documentElement.dataset.theme==='dark'");assert dashboard.locator('h2').first.inner_text()=='Tracked conversations';ctx.close()
print('PASS: extension loaded; worker, tab detection, background probe, readiness, review, cycle count, close/reopen, language and theme.')
