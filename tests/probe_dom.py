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
    # All requests are intercepted; this is a fictional local DOM, not a live account.
    page.route('**/*',lambda route:route.fulfill(status=200,content_type='text/html',body='<html></html>'))
    page.goto('https://chatgpt.com/c/fixture-draft')
    draft_cases=[
      ('draft present','<textarea id="prompt-textarea">Unsent fixture</textarea>',{'kind':'blocked','reason':'DRAFT_PRESENT'}),
      ('draft cleared','<textarea id="prompt-textarea"></textarea>',{'kind':'idle','draftAbsent':True}),
      ('busy and clear','<textarea id="prompt-textarea"></textarea><button data-testid="stop-button">Stop</button>',{'kind':'busy','draftAbsent':True}),
      ('busy with draft','<textarea id="prompt-textarea">Unsent fixture</textarea><button data-testid="stop-button">Stop</button>',{'kind':'blocked','reason':'DRAFT_PRESENT'}),
      ('busy missing composer','<button data-testid="stop-button">Stop</button>',{'kind':'unknown','reason':'COMPOSER_MISSING'}),
      ('disabled composer','<textarea id="prompt-textarea" disabled></textarea>',{'kind':'blocked','reason':'COMPOSER_DISABLED'}),
      ('alert with empty draft','<textarea id="prompt-textarea"></textarea><div role="alert">Fixture warning</div>',{'kind':'blocked','reason':'UI_ALERT','alertObservation':{'category':'alert','blockingReason':'ambiguous-alert'}}),
      ('ambiguous composer','<textarea id="prompt-textarea"></textarea><textarea data-testid="composer-input"></textarea>',{'kind':'unknown','reason':'COMPOSER_AMBIGUOUS'}),
    ]
    for name,html,expected in draft_cases:
        page.set_content('<style>[contenteditable],textarea{min-height:20px;min-width:100px}</style>'+html+'<div data-message-author-role="assistant">Synthetic marker</div>')
        got=page.evaluate('() => {'+code+'\nreturn probePage({action:"observeDraft",key:"https://chatgpt.com/c/fixture-draft",signal:true});}')
        assert got==expected,(name,got)
        print('PASS read-only',name)
    wrong=page.evaluate('() => {'+code+'\nreturn probePage({action:"observeDraft",key:"https://chatgpt.com/c/different"});}')
    assert wrong=={'kind':'unknown','reason':'TAB_CHANGED'},wrong
    print('PASS read-only wrong conversation identity')
    browser.close()
    print(f'{len(draft_cases)+1}/{len(draft_cases)+1} read-only draft DOM cases passed')
print(f'{len(fixtures)}/{len(fixtures)} synthetic DOM tests passed')
