"""Offline DOM classification only; no live account or page interactions."""
from pathlib import Path
from playwright.sync_api import sync_playwright

code = (Path(__file__).resolve().parents[1] / 'probe.js').read_text().replace('export function probePage', 'function probePage', 1)
cases = [
    ('status semantics', '<div role="status">Saved</div>', None),
    ('polite live region', '<div aria-live="polite">Saved</div>', None),
    ('nonmodal dialog', '<div role="dialog">Fixture information</div>', None),
    ('informational fixture mislabelled as alert', '<div role="alert">Saved</div>', ('alert', 'ambiguous-alert')),
    ('warning with same alert semantics', '<div role="alert">Fixture warning</div>', ('alert', 'ambiguous-alert')),
    ('alert with polite attribute still ambiguous', '<div role="alert" aria-live="polite">Saved</div>', ('alert', 'ambiguous-alert')),
    ('alertdialog', '<div role="alertdialog">Fixture warning</div>', ('blocking-dialog', 'alert-dialog')),
    ('modal', '<div role="dialog" aria-modal="true">Fixture dialog</div>', ('blocking-dialog', 'modal-dialog')),
    ('approval testid', '<button data-testid="approve-button">Fixture control</button>', ('approval-control', 'explicit-approval-control')),
    ('localized approval', '<button aria-label="Povoliť">Fixture control</button>', ('approval-control', 'explicit-approval-control')),
    ('approval alongside status', '<div role="status">Saved</div><button aria-label="Confirm">Confirm</button>', ('approval-control', 'explicit-approval-control')),
    ('modal prioritized over generic alert', '<div role="alert">Fixture text</div><div role="dialog" aria-modal="true">Fixture dialog</div>', ('blocking-dialog', 'modal-dialog')),
    ('hidden alert', '<div role="alert" hidden>Fixture warning</div>', None),
    ('aria-hidden alert', '<div aria-hidden="true"><div role="alert">Fixture warning</div></div>', None),
]
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/chromium', headless=True, args=['--no-sandbox'])
    page = browser.new_page()
    page.route('**/*', lambda route: route.abort())
    for name, markup, expected in cases:
        page.set_content('<textarea id="prompt-textarea"></textarea>' + markup)
        result = page.evaluate('() => {' + code + '\nreturn probePage();}')
        if expected is None:
            assert result['kind'] == 'idle' and 'alertObservation' not in result, (name, result)
        else:
            assert result == {'kind':'blocked','reason':'UI_ALERT','alertObservation':{'category':expected[0],'blockingReason':expected[1]}}, (name, result)
        print('PASS', name)
    browser.close()
print(f'{len(cases)}/{len(cases)} alert observation cases passed')
