"""Real isolated Chromium, manually staged exact source archives, fictional data.

Usage: python tests/unpacked_update_lifecycle.py BASE_SHA CANDIDATE_SHA
This is a manual source replacement and rollback test, not a native updater.
No network downloads, real OAuth, or owner profile access.
"""
from pathlib import Path
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright
import io
import json
import re
import shutil
import subprocess
import sys
import zipfile

root = Path(__file__).resolve().parents[1]
base, candidate = sys.argv[1:]
assert all(re.fullmatch(r'[a-f0-9]{40}', sha) for sha in (base, candidate))
assert base != candidate
def archive(sha, folder):
    data = subprocess.check_output(['git', 'archive', '--format=zip', sha], cwd=root)
    folder.mkdir()
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        z.extractall(folder)

def prepare_manifest(source, target, sha, private_config):
    prepared = target / 'manifest.prepared.json'
    subprocess.run(['node', str(source / 'scripts/prepare-drive-test-manifest.mjs'),
                    str(source / 'manifest.json'), str(private_config), str(prepared)],
                   check=True, capture_output=True)
    m = json.loads(prepared.read_text())
    m['version_name'] = f"{m['version']} (test {sha})"
    (target / 'manifest.json').write_text(json.dumps(m))
    prepared.unlink()
    return m

def launch(p, profile, install):
    ctx = p.chromium.launch_persistent_context(
        str(profile), executable_path='/usr/bin/chromium', headless=False,
        ignore_default_args=['--disable-extensions'],
        args=[f'--disable-extensions-except={install}', f'--load-extension={install}', '--no-sandbox'])
    ctx.route('https://chatgpt.com/**', lambda route: route.fulfill(status=200, content_type='text/html', body='<html><title>Fixture conversation</title><body>Offline fixture</body></html>'))
    sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event('serviceworker', timeout=20000)
    ext = sw.url.split('/')[2]
    page = ctx.new_page()
    page.goto(f'chrome-extension://{ext}/dashboard.html')
    page.wait_for_selector('#add')
    return ctx, page, ext

def rpc(page, kind, **kwargs):
    r = page.evaluate('(m)=>chrome.runtime.sendMessage(m)', {'type': kind, **kwargs})
    assert r['ok'], r.get('error')
    return r.get('data')

def captured(page):
    return page.evaluate("""async()=>{
      const s=(await chrome.storage.local.get('watchdog')).watchdog;
      const {createRememberedPasswordStore}=await import('./cloud-remembered-password.js');
      return {language:s.language,theme:s.theme,automationEnabled:s.automationEnabled,
        token:s.token,profiles:s.profiles,history:s.history,
        agents:s.agents.map(a=>({id:a.id,key:a.key,config:a.config,cycles:a.cycles,mode:a.mode})),
        remembered:await createRememberedPasswordStore(chrome.storage.local).read('fictional-account')};
    }""")

with sync_playwright() as p, TemporaryDirectory(prefix='am025-fixture-') as tmp:
    temp=Path(tmp); profile=temp/'browser-profile'; install=temp/'same-install-path'
    staged_base=temp/'base'; staged_candidate=temp/'candidate'; backup=temp/'backup'
    archive(base, staged_base); archive(candidate, staged_candidate)
    shutil.copytree(staged_base, install)
    ctx,page,ext=launch(p,profile,install)
    ctx.close()
    private_config=temp/'fixture-oauth.json'
    private_config.write_text(json.dumps({'clientId':'123456789-fictional-test.apps.googleusercontent.com',
                                        'installedExtensionId':ext,'registeredExtensionId':ext}))
    original_manifest=prepare_manifest(staged_base,install,base,private_config)
    (install/'unrelated-local-fixture.txt').write_text('keep local fixture')
    ctx,page,ext2=launch(p,profile,install)
    assert ext2==ext
    assert page.evaluate('chrome.runtime.getManifest().oauth2')==original_manifest['oauth2']
    rpc(page,'settings',automationEnabled=False,language='en',theme='dark',token='fictional-local-token')
    chat=ctx.new_page(); chat.goto('https://chatgpt.com/c/fixture-update')
    page.evaluate("""async()=>{
      const {PROFILE_TEMPLATE}=await import('./profiles.js');
      const p=structuredClone(PROFILE_TEMPLATE);
      Object.assign(p,{id:'fixture-profile',name:'Fixture',autoRegister:false});
      Object.assign(p.github,{repo:'example/project',path:'queue.json'});
      const r=await chrome.runtime.sendMessage({type:'profileSave',profile:p});
      if(!r.ok)throw Error(r.error);
      const {createRememberedPasswordStore}=await import('./cloud-remembered-password.js');
      await createRememberedPasswordStore(chrome.storage.local).save('fictional-account','fictional-password');
    }""")
    tab=next(t for t in rpc(page,'list')['tabs'] if t['url'].endswith('/fixture-update'))
    rpc(page,'add',tabId=tab['id'],config={'name':'Fixture agent','packageId':'EX-001','autoContinue':False})
    expected=captured(page)
    assert len(expected['profiles'])==1 and len(expected['agents'])==1 and expected['history']
    assert expected['token']=='fictional-local-token' and expected['remembered']=='fictional-password'
    ctx.close()
    shutil.copytree(install,backup)
    # Copy staged tracked source into the SAME directory; preserve unrelated local files.
    shutil.copytree(staged_candidate,install,dirs_exist_ok=True)
    new_manifest=prepare_manifest(staged_candidate,install,candidate,private_config)
    assert new_manifest['oauth2']==original_manifest['oauth2']
    assert new_manifest.get('key')==original_manifest.get('key')
    assert set(new_manifest['permissions'])==set(original_manifest['permissions'])
    ctx,page,ext3=launch(p,profile,install)
    assert ext3==ext
    page.wait_for_function("(sha)=>document.querySelector('#versionInstalled').textContent.includes(sha)",arg=candidate)
    assert page.evaluate('chrome.runtime.getManifest().version_name')==new_manifest['version_name']
    assert page.evaluate('chrome.runtime.getManifest().oauth2')==original_manifest['oauth2']
    assert captured(page)==expected
    assert (install/'unrelated-local-fixture.txt').read_text()=='keep local fixture'
    print('PASS: exact archived candidate at original path, same Chromium ID and manifest version, new declared commit, OAuth fields, profiles, token, history, stopped inventory, remembered password and local file preserved',flush=True)
    ctx.close()
    # Source rollback: remove only the added staged files, restore backup files.
    for file in staged_candidate.rglob('*'):
        if file.is_file():
            rel=file.relative_to(staged_candidate)
            if not (backup/rel).exists():
                (install/rel).unlink()
    shutil.copytree(backup,install,dirs_exist_ok=True)
    ctx,page,ext4=launch(p,profile,install)
    assert ext4==ext
    assert page.evaluate('chrome.runtime.getManifest().version_name')==original_manifest['version_name']
    assert page.evaluate('chrome.runtime.getManifest().oauth2')==original_manifest['oauth2']
    assert captured(page)==expected
    assert (install/'unrelated-local-fixture.txt').read_text()=='keep local fixture'
    print('PASS: source rollback at same path with original identity, local manifest and stored fixture state',flush=True)
    ctx.close()
