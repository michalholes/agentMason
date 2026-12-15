"""Real Chromium extension storage lifecycle, fictional credentials, no live OAuth."""
from pathlib import Path
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]
def launch(p,profile):
    ctx=p.chromium.launch_persistent_context(profile,executable_path='/usr/bin/chromium',headless=False,ignore_default_args=['--disable-extensions'],args=[f'--disable-extensions-except={root}',f'--load-extension={root}','--no-sandbox'])
    worker=ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event('serviceworker',timeout=15000)
    ext=worker.url.split('/')[2]
    page=ctx.new_page()
    page.goto(f'chrome-extension://{ext}/dashboard.html')
    page.wait_for_selector('#add')
    return ctx,page,ext
with sync_playwright() as p, TemporaryDirectory() as profile:
    ctx,page,ext=launch(p,profile)
    assert page.evaluate("""async()=>{
      const {createRememberedPasswordStore}=await import('./cloud-remembered-password.js');
      const {createCloudAccountSession}=await import('./cloud-account-session.js');
      const store=createRememberedPasswordStore(chrome.storage.local);
      const session=createCloudAccountSession(chrome.storage.session);
      if(await store.has('fictional-account'))return false;
      await store.save('fictional-account','fictional-password');
      await session.save('fictional-account');
      return await store.has('fictional-account') && await session.read()==='fictional-account';
    }""")
    ctx.close()
    ctx,page,ext2=launch(p,profile)
    assert ext==ext2
    assert page.evaluate("""async()=>{
      const {createRememberedPasswordStore}=await import('./cloud-remembered-password.js');
      const {createCloudAccountSession}=await import('./cloud-account-session.js');
      const store=createRememberedPasswordStore(chrome.storage.local);
      const session=createCloudAccountSession(chrome.storage.session);
      const snapshot=await chrome.runtime.sendMessage({type:'list'});
      const exported=await chrome.runtime.sendMessage({type:'configurationExport'});
      const status=await chrome.runtime.sendMessage({type:'cloudStatus'});
      return await store.read('fictional-account')==='fictional-password' &&
        await store.read('different-account')===null && await session.read()===null &&
        snapshot.ok && exported.ok && status.ok && status.data.automatic.enabled===false &&
        !JSON.stringify([snapshot,exported,status]).includes('fictional-password');
    }""")
    print('PASS: real Chrome local storage persists across full browser restart; session storage clears; account isolation, no automatic sync or exported password')
    page.locator('#settingsToggle').click()
    page.locator('#cloudForgetPassword').wait_for(state='visible')
    from playwright.sync_api import expect
    expect(page.locator('#cloudForgetPassword')).to_be_enabled()
    assert page.locator('#cloudControls').is_hidden()
    page.locator('#cloudForgetPassword').click()
    expect(page.locator('#cloudForgetPassword')).to_be_disabled()
    assert page.evaluate("""async()=>{
      const {createRememberedPasswordStore}=await import('./cloud-remembered-password.js');
      return !await createRememberedPasswordStore(chrome.storage.local).has('fictional-account');
    }""")
    ctx.close()
    ctx,page,_=launch(p,profile)
    assert page.evaluate("""async()=>{
      const {createRememberedPasswordStore}=await import('./cloud-remembered-password.js');
      return !await createRememberedPasswordStore(chrome.storage.local).has('fictional-account');
    }""")
    print('PASS: real worker forget command removes credential across another browser restart')
    ctx.close()
