"""Read-only, fictional response/card layouts. All network requests intercepted."""
from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]
code=(root/'probe.js').read_text().replace('export function probePage','function probePage',1)
url='https://chatgpt.com/c/fixture-artifact'
user='<section><h4 data-conversation-role="user">User</h4><div>Fixture prompt</div></section>'
head='<h4 data-conversation-role="assistant">Assistant</h4>'
body='<div data-response-body="a1"><p>Fixture response</p><p>AW_CONTINUE</p></div>'
card='<div data-testid="file-download-card"><button>Fixture.md</button></div>'
def turn(*parts): return '<section>'+head+''.join(parts)+'</section>'
cases=[
 ('ordinary',turn(body),'observed','not-observed',None,'a1'),
 ('card inside response',turn(body.replace('</div>',card+'</div>')),'observed','observed',None,'a1'),
 ('card after response',turn(body,card),'observed','observed',None,'a1'),
 ('card before response',turn(card,body),'observed','observed',None,'a1'),
 ('card before body with later paragraph',turn(card,body,'<p>Later prose</p>'),'observed','observed','SIGNAL_MISSING',None),
 ('card before body with later unknown wrapper',turn(card,body,'<div><span>Later prose</span></div>'),'observed','observed','SIGNAL_MISSING',None),
 ('card before body with later direct text',turn(card,body,'Later prose'),'observed','observed','SIGNAL_MISSING',None),
 ('card after body with later prose',turn(body,card,'<p>Later prose</p>'),'observed','observed','SIGNAL_MISSING',None),
 ('card inside body with later sibling prose',turn(body.replace('</div>',card+'</div>'),'<div>Later prose</div>'),'observed','observed','SIGNAL_MISSING',None),
 ('card before body with hidden tail',turn(card,body,'<p hidden>Hidden prose</p>'),'observed','observed',None,'a1'),
 ('card before body with real action control',turn(card,body,'<div class="turn-action-controls"><button>Copy</button></div>'),'observed','observed',None,'a1'),
 ('card before body with unverified action text',turn(card,body,'<div class="turn-action-controls"><button>Copy</button><p>Later prose</p></div>'),'observed','observed','SIGNAL_MISSING',None),

 ('attachment only',turn(card),'missing','observed','SIGNAL_RESPONSE_BODY_MISSING',None),
 ('attachment label is marker',turn('<div data-response-body="a1">'+card.replace('Fixture.md','AW_CONTINUE')+'</div>'),'observed','observed','SIGNAL_NOT_PLAIN',None),
 ('quoted marker before card',turn(body.replace('<p>AW_CONTINUE</p>','<blockquote><p>AW_CONTINUE</p></blockquote>').replace('</div>',card+'</div>')),'observed','observed','SIGNAL_MISSING',None),
 ('code marker before card',turn(body.replace('<p>AW_CONTINUE</p>','<p><code>AW_CONTINUE</code></p>').replace('</div>',card+'</div>')),'observed','observed','SIGNAL_MISSING',None),
 ('later prose inside body',turn(body.replace('</div>',card+'<p>Later prose</p></div>')),'observed','observed','SIGNAL_MISSING',None),
 ('inline marker before card',turn(body.replace('<p>AW_CONTINUE</p>','<p>Not a standalone AW_CONTINUE</p>').replace('</div>',card+'</div>')),'observed','observed','SIGNAL_MISSING',None),
 ('unrecognized wrapper',turn(body.replace('</div>','<div>Fixture.md</div></div>')),'observed','not-observed','SIGNAL_MISSING',None),
 ('card containing actual prose',turn(body.replace('</div>',card.replace('</div>','<p>Later prose</p></div>')+'</div>')),'observed','observed','SIGNAL_MISSING',None),
 ('card before ambiguous body',turn(card,body,body.replace('a1','a2')),'missing','observed','SIGNAL_RESPONSE_BODY_MISSING',None),
 ('generic download in body',turn(body.replace('</div>','<a download href="/fixture">Fixture.pdf</a></div>')),'observed','observed','SIGNAL_MISSING',None),

 ('unavailable body',turn('<div>Fixture response</div>'),'missing','unknown','SIGNAL_RESPONSE_BODY_MISSING',None),
 ('hidden card',turn(body,'<div hidden>'+card+'</div>'),'observed','not-observed',None,'a1'),
 ('explicit download link',turn(body,'<a download href="/fixture">Fixture.pdf</a>'),'observed','observed',None,'a1'),
 ('unknown metadata','<div>Fixture response</div>','unknown','unknown','SIGNAL_LAST_TURN_USER',None),
 ('earlier card not latest',turn(card)+user+turn(body.replace('a1','a2')),'observed','not-observed',None,'a2'),
 ('later user',turn(body,card)+user,'unknown','unknown','SIGNAL_LAST_TURN_USER',None),
]
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox'])
    page=browser.new_page()
    page.route('**/*',lambda route:route.fulfill(status=200,content_type='text/html',body='<html></html>'))
    page.goto(url)
    def probe(**kwargs):
        return page.evaluate('(request)=>{'+code+'\nreturn probePage(request);}',kwargs)
    for name,html,b,a,reason,signal in cases:
        page.set_content('<main>'+user+html+'</main><textarea id="prompt-textarea"></textarea>')
        baseline=probe(signal=True)
        got=probe(signal=True,observeResponse=True,key=url)
        observation=got.pop('responseObservation')
        assert observation=={'body':b,'artifact':a},(name,observation)
        assert got==baseline,(name,baseline,got)
        assert got.get('signalReason')==reason and got.get('signalId')==signal,(name,got)
        print('PASS',name,'observation',observation,'existing parser',got.get('signalReason') or 'marker identified')
    page.set_content('<main>'+user+turn(body,card)+'</main><textarea id="prompt-textarea"></textarea>')
    assert probe(signal=True,observeResponse=True,key='https://chatgpt.com/c/other')=={'kind':'unknown','reason':'TAB_CHANGED'}
    print('PASS wrong conversation diagnostic is unknown')
    page.set_content('<main>'+user+turn(body,card)+'</main><button data-testid="stop-button">Stop</button>')
    assert probe(signal=True,observeResponse=True,key=url)=={'kind':'busy'}
    print('PASS busy does not infer a response')
    page.set_content('<main>'+user+turn(body,card)+'</main><textarea id="prompt-textarea">Fixture draft</textarea>')
    assert probe(signal=True,observeResponse=True,key=url)=={'kind':'blocked','reason':'DRAFT_PRESENT'}
    print('PASS draft diagnostics remain unchanged')
    # Legacy role metadata is independently scoped to the latest assistant turn.
    legacy_user='<div data-message-author-role="user" data-message-id="u1">Fixture prompt</div>'
    legacy_assistant='<div data-message-author-role="assistant" data-message-id="a1"><div class="markdown"><p>AW_CONTINUE</p></div>'+card+'</div>'
    page.set_content('<main>'+legacy_user+legacy_assistant+'</main><textarea id="prompt-textarea"></textarea>')
    got=probe(signal=True,observeResponse=True,key=url)
    assert got.pop('responseObservation')=={'body':'observed','artifact':'observed'} and got==probe(signal=True)
    print('PASS legacy artifact scoped to latest assistant')
    page.set_content('<main>'+legacy_user+legacy_assistant+turn(body)+'</main><textarea id="prompt-textarea"></textarea>')
    got=probe(signal=True,observeResponse=True,key=url)
    assert got.pop('responseObservation')=={'body':'unknown','artifact':'unknown'} and got==probe(signal=True)
    print('PASS mixed role metadata remains unknown')
    browser.close()
print(f'{len(cases)+5}/{len(cases)+5} artifact observation DOM scenarios passed')
