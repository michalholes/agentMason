"""Real Linux Chromium optional Native Messaging binding lifecycle.

Uses a disposable browser profile, an isolated HOME and a harmless status-only
fixture host. xdotool operates only the disposable Xvfb browser permission dialog.
No Windows registry, real updater, owner profile or package installation is used.
Run: xvfb-run -a /path/to/venv/bin/python tests/native_update_binding.py
"""
from pathlib import Path
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright, expect
import json
import os
import subprocess
import time

root = Path(__file__).resolve().parents[1]
def bindings(page):
    return page.evaluate("""async()=>({
      granted:await chrome.permissions.contains({permissions:['nativeMessaging']}),
      send:typeof chrome.runtime.sendNativeMessage,
      connect:typeof chrome.runtime.connectNative
    })""")

with sync_playwright() as p, TemporaryDirectory(prefix='am-native-binding-') as tmp:
    temp = Path(tmp)
    home, config, profile = temp/'home', temp/'config', temp/'profile'
    home.mkdir(); config.mkdir()
    env = dict(os.environ, HOME=str(home), XDG_CONFIG_HOME=str(config))
    ctx = p.chromium.launch_persistent_context(
        str(profile), executable_path='/usr/bin/chromium', headless=False,
        ignore_default_args=['--disable-extensions'], env=env,
        args=[f'--disable-extensions-except={root}', f'--load-extension={root}', '--no-sandbox'])
    try:
        # Keep fixture pages and host offline; do not make real project requests.
        ctx.route('https://api.github.com/**', lambda route: route.abort())
        sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event('serviceworker', timeout=20000)
        ext = sw.url.split('/')[2]
        page = ctx.new_page(); page.goto(f'chrome-extension://{ext}/dashboard.html')
        page.locator('#settingsToggle').click()
        button = page.locator('#versionNativeStatus')
        result = page.locator('#versionNativeResult')
        expect(button).to_be_visible()
        before = bindings(page)
        assert before == {'granted':False,'send':'undefined','connect':'undefined'}, before
        # The real Chrome permission prompt is approved explicitly in the isolated
        # test browser, not by altering permission storage or using an override.
        page.bring_to_front(); button.click()
        time.sleep(2)
        subprocess.run(['xdotool','key','Tab','Return'],check=True)
        expect(button).to_be_enabled(timeout=20000)
        after = bindings(page)
        assert after['granted'] is True, after
        if after['send']=='undefined':
            expect(result).to_contain_text('Ctrl+R')
            expect(result).not_to_contain_text('is not a function')
            print('PASS: actual permission grant leaves stale dashboard binding absent; actionable fresh-document diagnostic',flush=True)
        else:
            assert after['send']=='function',after
            expect(result).to_contain_text('Specified native messaging host not found')
            print('PASS: actual permission grant exposes binding immediately; no stale-binding assumption',flush=True)

        # A fresh document is the supported correction; extension reload alone
        # does not guarantee that the old dashboard document was replaced.
        page.reload(); page.locator('#settingsToggle').click(); expect(button).to_be_visible()
        fresh = bindings(page)
        assert fresh == {'granted':True,'send':'function','connect':'function'},fresh
        button.click(); expect(button).to_be_enabled(timeout=20000)
        expect(result).to_contain_text('Specified native messaging host not found')
        expect(result).not_to_contain_text('Ctrl+R')
        print('PASS: fresh dashboard has real API, reports absent native host distinctly',flush=True)

        # A harmless local fixture host accepts only the status request and
        # returns a fictional declared build. No updater commands or file swaps.
        fixture = temp/'fixture-host.py'
        calls = temp/'calls.txt'
        version = page.evaluate('chrome.runtime.getManifest().version')
        fixture.write_text(f"""#!/usr/bin/python3
import json, struct, sys
from pathlib import Path
assert sys.argv[1]=='chrome-extension://{ext}/'
head=sys.stdin.buffer.read(4)
n=struct.unpack('<I',head)[0]
message=json.loads(sys.stdin.buffer.read(n))
assert message=={{'protocol':1,'action':'status'}}, message
with Path({str(calls)!r}).open('a') as f:f.write('status\\n')
data=json.dumps({{'status':'ready','version':{version!r},'commit':None,'canRollback':False}}).encode()
sys.stdout.buffer.write(struct.pack('<I',len(data))+data)
sys.stdout.buffer.flush()
""")
        fixture.chmod(0o700)
        manifest = {'name':'com.agentmason.updater','description':'Disposable status fixture',
                    'path':str(fixture),'type':'stdio','allowed_origins':[f'chrome-extension://{ext}/']}
        # Chromium user-level lookup paths vary with --user-data-dir. Both
        # potential locations are inside the disposable test directory.
        for directory in [config/'chromium'/'NativeMessagingHosts',profile/'NativeMessagingHosts']:
            directory.mkdir(parents=True,exist_ok=True)
            (directory/'com.agentmason.updater.json').write_text(json.dumps(manifest))
        page.reload(); page.locator('#settingsToggle').click(); expect(button).to_be_visible()
        assert not calls.exists(), 'Host ran without explicit click'
        button.click(); expect(button).to_be_enabled(timeout=20000)
        assert calls.read_text()=='status\n',result.inner_text()
        expect(result).to_contain_text('presný commit nepoznáme')
        print('PASS: actual Chrome Native Messaging round trip to isolated status-only fixture, no background invocation',flush=True)

        # A registered host that exits before responding is not a missing binding.
        fixture.write_text('#!/usr/bin/python3\nraise SystemExit(1)\n')
        button.click();expect(button).to_be_enabled(timeout=20000)
        assert bindings(page)['send']=='function'
        assert calls.read_text()=='status\n'
        expect(result).to_contain_text('Komunikácia s aktualizátorom zlyhala')
        expect(result).not_to_contain_text('Ctrl+R')
        print('PASS: real native host exits without a response; outcome unverified, no retry',flush=True)
    finally:
        ctx.close()
