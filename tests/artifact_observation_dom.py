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
# Reconstructed sanitized resource group. Only the row/group structure and SK labels
# are owner-observed; enclosing role/response layouts and English labels are fixtures.
def resource(name='example.md',lang='sk',hover=False):
    preview,kind,openfile,download = ('Otvoriť ukážku súboru ','Dokument','Otvoriť súbor','Stiahnuť súbor') if lang=='sk' else ('Open file preview ','Document','Open file','Download file')
    return f'''<span class="group/resource-row relative only:rounded-[inherit]">
<button aria-busy="false" aria-label="{preview}{name}" class="absolute inset-0 rounded-[inherit]" type="button"></button>
<span class="flex min-w-0 items-center text-start relative gap-3 py-3 pe-14 ps-[var(--resource-card-row-padding-x)] pointer-events-none relative z-10">
<svg aria-hidden="true" class="text-file-document shrink-0" width="16" height="16"></svg>
<span class="flex min-w-0 flex-1 flex-col">
<span class="truncate text-size-chat font-medium text-default" data-state="closed">{name}</span>
<span class="truncate text-size-chat-sm text-secondary">
<span class="group-focus-within/resource-row:hidden group-hover/resource-row:hidden" {'style="display:none"' if hover else ''}>{kind}</span>
<span class="hidden group-focus-within/resource-row:inline group-hover/resource-row:inline" data-markdown-copy="exclude" style="display:{'inline' if hover else 'none'}">{openfile}</span>
</span></span>
<span class="absolute end-3 top-1/2 -translate-y-1/2"><span class="pointer-events-none relative z-20 opacity-0 group-focus-within/resource-row:opacity-100 group-hover/resource-row:opacity-100"><button type="button" aria-label="{download}" data-state="closed"><svg aria-hidden="true" width="16" height="16"></svg></button></span></span></span></span>'''
def group(*rows):
    return '<div class="mt-3 w-full max-w-120"><div class="flex max-w-[min(100%,var(--resource-card-max-width,100%))] flex-col overflow-hidden font-sans text-default [--resource-card-row-padding-x:0.75rem] border border-default rounded-2xl bg-surface-elevated [--resource-card-row-padding-x:1rem]"><div class="flex flex-col divide-y divide-border-subtle">'+''.join(rows)+'</div></div></div>'

doc_marker='<p data-d-component="text"><span data-d-stream-run="" data-d-text-flow="run">AW_CONTINUE</span></p>'
doc_body=body.replace('<p>AW_CONTINUE</p>',doc_marker)
docs=group(resource(),resource('other.md'))
single=group(resource())
hovered=group(resource(hover=True),resource('other.md',hover=True))
english=group(resource(lang='en'),resource('other.md',lang='en',hover=True))
action='<div class="turn-action-controls"><button>Copy</button></div>'
def inside(card_group, marker=doc_marker):
    return '<div data-response-body="a1"><p>Fixture response</p>'+marker+card_group+'</div>'
cases=[
 ('observed two grouped resource rows inside body',turn(inside(docs),action),'observed','observed',None,'a1'),
 ('single resource row',turn(inside(single)),'observed','observed',None,'a1'),
 ('hovered resource rows',turn(inside(hovered)),'observed','observed',None,'a1'),
 ('synthetic English labels',turn(inside(english)),'observed','observed',None,'a1'),
 ('resource group after body',turn(doc_body,docs,action),'observed','observed',None,'a1'),
 ('resource group before body',turn(docs,doc_body,action),'observed','observed',None,'a1'),
 ('resource group before and after body',turn(single,doc_body,docs,action),'observed','observed',None,'a1'),
 ('resource group after body with later prose',turn(doc_body,docs,'<p>Later prose</p>'),'observed','observed','SIGNAL_MISSING',None),
 ('resource group before body with later prose',turn(docs,doc_body,'<p>Later prose</p>'),'observed','observed','SIGNAL_MISSING',None),
 ('resource group inside with later prose',turn(inside(docs+'<p>Later prose</p>')),'observed','observed','SIGNAL_MISSING',None),
 ('resource group inside with later sibling prose',turn(inside(docs),'<p>Later prose</p>'),'observed','observed','SIGNAL_MISSING',None),
 ('missing marker with resource group',turn(inside(docs,'<p>Finished.</p>')),'observed','observed','SIGNAL_MISSING',None),
 ('quoted marker with resource group',turn(inside(docs,'<blockquote>'+doc_marker+'</blockquote>')),'observed','observed','SIGNAL_MISSING',None),
 ('inline marker with resource group',turn(inside(docs,'<p>Not standalone AW_CONTINUE</p>')),'observed','observed','SIGNAL_MISSING',None),
 ('code marker with resource group',turn(inside(docs,'<p><code>AW_CONTINUE</code></p>')),'observed','observed','SIGNAL_MISSING',None),
 ('filename marker alone',turn(inside(group(resource('AW_CONTINUE')),'')),'observed','observed','SIGNAL_MISSING',None),
 ('resource group without response body',turn(docs),'missing','observed','SIGNAL_RESPONSE_BODY_MISSING',None),
 ('ambiguous response bodies with resource group',turn(docs,doc_body,doc_body.replace('a1','a2')),'missing','observed','SIGNAL_RESPONSE_BODY_MISSING',None),
 ('unrecognized group with missing preview label',turn(inside(docs.replace('Otvoriť ukážku súboru example.md','Unknown'))),'observed','not-observed','SIGNAL_MISSING',None),
 ('unrecognized group with extra prose',turn(inside(docs.replace('</button>','</button><p>More prose</p>',1))),'observed','not-observed','SIGNAL_MISSING',None),
 ('unrecognized group with extra row metadata',turn(inside(docs.replace('example.md</span>','example.md</span><span>Other prose</span>',1))),'observed','not-observed','SIGNAL_MISSING',None),
 ('unrecognized group with missing download control',turn(inside(docs.replace('Stiahnuť súbor','Unknown'))),'observed','not-observed','SIGNAL_MISSING',None),
 ('resource class alone',turn(inside('<span class="group/resource-row">Later prose</span>')),'observed','not-observed','SIGNAL_MISSING',None),
 ('unrecognized resource group outside body',turn(doc_body,docs.replace('Stiahnuť súbor','Unknown')),'observed','not-observed','SIGNAL_MISSING',None),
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
    # Both plausible enclosing role layouts are fictional; the exact owner
    # turn ancestor markup remains unobserved.
    legacy_doc='<div data-message-author-role="assistant" data-message-id="a1"><div class="markdown">'+doc_marker+'</div>'+docs+'</div>'
    legacy_cases=[
        ('legacy resource group outside markdown',legacy_doc,'a1'),
        ('legacy resource group inside markdown',legacy_doc.replace('</div>'+docs,docs+'</div>'),'a1'),
        ('legacy resource group followed by sibling prose',legacy_doc.replace(docs,docs+'<p>More prose</p>'),None),
        ('legacy unrecognized resource group outside markdown',legacy_doc.replace('Stiahnuť súbor','Unknown'),None),
        ('legacy resource group with missing stable ID',legacy_doc.replace('data-message-id="a1"',''),None),
    ]
    for name,html,expected in legacy_cases:
        page.set_content('<main>'+legacy_user+html+'</main><textarea id="prompt-textarea"></textarea>')
        got=probe(signal=True,observeResponse=True,key=url)
        assert got.get('signalId')==expected,(name,got)
        print('PASS',name)
    browser.close()
print(f'{len(cases)+10}/{len(cases)+10} artifact observation DOM scenarios passed')
