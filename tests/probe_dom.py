"""Synthetic DOM tests; no live ChatGPT or other remote site access."""
from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]
code=(root/'probe.js').read_text().replace('export function probePage','function probePage',1)
fixtures=[
 ('legacy', '<div id="prompt-textarea" contenteditable="true"></div>', 'idle', None),
 ('wrapper', '<div id="prompt-textarea"><div contenteditable="true" role="textbox"></div></div>', 'idle', None),
 ('new-testid','<div data-testid="composer-input" contenteditable="true"></div>','idle',None),
 ('rich-text','<main><form><div class="ProseMirror" contenteditable="true"></div></form></main>','idle',None),
 ('aria','<main><form><div role="textbox" contenteditable="true"></div></form></main>','idle',None),
 ('send-form','<form><textarea></textarea><button data-testid="send-button">Send</button></form>','idle',None),
 ('stop','<button data-testid="stop-button">Stop</button>','busy',None),
 ('alert','<div role="alert">Notice</div><button data-testid="stop-button">Stop</button>','blocked','UI_ALERT'),
 ('readonly','<textarea id="prompt-textarea" readonly></textarea>','blocked','COMPOSER_DISABLED'),
 ('draft','<div id="prompt-textarea" contenteditable="true">Draft</div>','blocked','DRAFT_PRESENT'),
 ('search','<main><form><input type="search"><textarea name="unrelated"></textarea></form></main>','unknown','COMPOSER_MISSING'),
 ('ambiguous','<main><form><div class="ProseMirror" contenteditable="true"></div><div role="textbox" contenteditable="true"></div></form></main>','unknown','COMPOSER_AMBIGUOUS'),
 ('hidden','<div id="prompt-textarea" contenteditable="true" style="display:none"></div>','unknown','COMPOSER_MISSING'),
 ('empty','<main></main>','unknown','COMPOSER_MISSING'),
]
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox'])
    page=browser.new_page()
    for name,html,kind,reason in fixtures:
        page.set_content('<style>[contenteditable],textarea{min-height:20px;min-width:100px}</style>'+html)
        got=page.evaluate('() => {'+code+'\nreturn probePage();}')
        assert got['kind']==kind and got.get('reason')==reason,(name,got)
        print('PASS',name,got)
    browser.close()
print(f'{len(fixtures)}/{len(fixtures)} synthetic DOM tests passed')
