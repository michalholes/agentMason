"""Synthetic about:blank DOM only; network is aborted. Local send tests substitute the origin guard in-memory, not in the shipped extension."""
from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]
code=(root/'probe.js').read_text().replace('export function probePage','function probePage',1)
url='about:blank'
# Production origin guard remains intact; test dispatch mechanics only on a local fixture.
local_code=code.replace("const sameChat=()=>{try{const u=new URL(location.href),m=u.pathname.match(/(?:^|\\/)c\\/([a-zA-Z0-9-]+)\\/?$/);return u.origin==='https://chatgpt.com'&&!!m&&`https://chatgpt.com/c/${m[1]}`===request.key;}catch{return false;}};", "const sameChat=()=>location.href==='about:blank'&&request.key==='about:blank';")
assert local_code!=code
user='<div data-message-author-role="user" data-message-id="u1">Test</div>'
def reply(body, id='a1'):
    return f'<div data-message-author-role="assistant" data-message-id="{id}"><div class="markdown">{body}</div></div>'
editor='<form onsubmit="return false"><textarea id="prompt-textarea"></textarea><button type="button" data-testid="send-button" disabled>Send</button></form>'
handler='''<script>window.clicks=0;const ed=document.querySelector('textarea');const btn=document.querySelector('button[data-testid="send-button"]');if(ed&&btn){ed.addEventListener('input',()=>btn.disabled=!ed.value.trim());btn.addEventListener('click',()=>{window.clicks++;const d=document.createElement('div');d.dataset.messageAuthorRole='user';d.dataset.messageId='u'+(window.clicks+1);d.textContent=ed.value;document.querySelector('main').append(d);ed.value='';btn.disabled=true;});}</script>'''
fixtures=[
 ('valid',reply('<p>Working.</p><p>AW_CONTINUE</p>'),'a1'),
 ('no-marker',reply('<p>Need user confirmation.</p>'),None),
 ('marker-middle',reply('<p>AW_CONTINUE</p><p>Something else.</p>'),None),
 ('inline',reply('<p>Use AW_CONTINUE.</p>'),None),
 ('quote',reply('<blockquote><p>AW_CONTINUE</p></blockquote>'),None),
 ('code',reply('<pre><code>AW_CONTINUE</code></pre>'),None),
 ('inline-code',reply('<p><code>AW_CONTINUE</code></p>'),None),
 ('old-marker',reply('<p>AW_CONTINUE</p>')+reply('<p>New reply.</p>','a2'),None),
 ('new-user-turn',reply('<p>AW_CONTINUE</p>')+'<div data-message-author-role="user" data-message-id="u2">Next</div>',None),
 ('hidden-marker',reply('<p>Other</p><p hidden>AW_CONTINUE</p>'),None),
 ('no-id',reply('<p>AW_CONTINUE</p>',''),None),
 ('nested-paragraph',reply('<div><section><p>Working.</p><div><p><span>AW_CONTINUE</span></p></div></section></div>'),'a1'),
 ('span-only',reply('<div>Working.</div><div>AW_<span>CONTINUE</span></div>'),'a1'),
 ('br-lines',reply('<div>Working.<br>AW_CONTINUE</div>'),'a1'),
 ('role-without-markdown','<div data-message-author-role="assistant" data-message-id="a1"><div>Working.</div><div>AW_CONTINUE</div></div>','a1'),
 ('id-on-parent','<section data-message-id="a1"><div data-message-author-role="assistant"><div class="markdown">Working.<br>AW_CONTINUE</div></div></section>','a1'),
 ('id-on-content','<div data-message-author-role="assistant"><div class="markdown" data-message-id="a1">Working.<br>AW_CONTINUE</div></div>','a1'),
 ('nested-content-roots',reply('<div data-message-content><div class="markdown"><p>Working.</p><div>AW_CONTINUE</div></div></div>'),'a1'),
 ('later-content-block','<div data-message-author-role="assistant" data-message-id="a1"><div class="markdown">AW_CONTINUE</div><div data-message-content>Later text.</div></div>',None),
 ('nested-quote',reply('<div><blockquote><div><span>AW_CONTINUE</span></div></blockquote></div>'),None),
 ('split-code',reply('<p>AW_<code>CONTINUE</code></p>'),None),
 ('user-only-marker',reply('<div>Other.</div>')+'<div data-message-author-role="user" data-message-id="u2">AW_CONTINUE</div>',None),
 ('ambiguous-parent-id','<section data-message-id="a1"><div data-message-author-role="assistant">Earlier.</div><div data-message-author-role="assistant">AW_CONTINUE</div></section>',None),
 ('duplicate-id',reply('<div>Earlier.</div>')+reply('<div>AW_CONTINUE</div>'),None),
 ('ambiguous-content-id','<div data-message-author-role="assistant"><div data-message-id="a1">Earlier.</div><div data-message-id="a2">AW_CONTINUE</div></div>',None),

]
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox'])
    page=browser.new_page()
    page.route('**/*',lambda route:route.abort())
    def load(turns, extras='', ed=editor, script=handler):
        page.goto("about:blank")
        page.set_content('<html><body><main>'+user+turns+'</main>'+ed+extras+script+'</body></html>')
    def probe(**kwargs):return page.evaluate('(request)=>{'+(local_code if kwargs.get('action')=='send' else code)+'\nreturn probePage(request);}',kwargs)
    def send(**kwargs):return probe(action='send',key=url,signalId='a1',prompt='Pokračuj',**kwargs)
    for name,html,expected in fixtures:
        load(html);got=probe(signal=True);assert got.get('signalId')==expected,(name,got);print('PASS',name)
    load(reply('<div>AW_CONTINUE</div>',''));assert probe(signal=True)['signalReason']=='SIGNAL_ID_MISSING';print('PASS diagnostic missing ID')
    load(reply('<div>Other.</div>'));assert probe(signal=True)['signalReason']=='SIGNAL_MISSING';print('PASS diagnostic missing marker')
    load(reply('<blockquote><p>AW_CONTINUE</p></blockquote>'));assert probe(signal=True)['signalReason']=='SIGNAL_NOT_PLAIN';print('PASS diagnostic quoted marker')
    load(reply('<p>Working.</p><p>AW_CONTINUE</p>').replace('data-message-author-role="assistant"','style="display:contents" data-message-author-role="assistant"'));assert probe(signal=True)['signalId']=='a1';print('PASS display contents assistant')
    page.set_content('<main>'+user.replace('data-message-author-role="user"','style="display:contents" data-message-author-role="user"')+reply('<p>AW_CONTINUE</p>').replace('data-message-author-role="assistant"','style="display:contents" data-message-author-role="assistant"')+'</main>'+editor);assert probe(signal=True)['signalId']=='a1';print('PASS display contents user and assistant')
    page.set_content('<main><div>AW_CONTINUE</div></main>'+editor);assert probe(signal=True)['signalReason']=='SIGNAL_ROLE_METADATA_MISSING';print('PASS absent role metadata rejected')
    page.set_content('<main><div hidden>'+user+reply('<p>AW_CONTINUE</p>')+'</div></main>'+editor);assert probe(signal=True)['signalReason']=='SIGNAL_NO_VISIBLE_TURNS';print('PASS hidden turns rejected')
    load(reply('<p>AW_CONTINUE</p>')+user.replace('u1','u2'));assert probe(signal=True)['signalReason']=='SIGNAL_LAST_TURN_USER';print('PASS latest user turn rejected')
    page.set_content('<main>'+reply('<p>AW_CONTINUE</p>')+'</main>'+editor);assert probe(signal=True)['signalReason']=='SIGNAL_USER_TURN_MISSING';print('PASS missing user turn rejected')
    load(reply('<p>AW_CONTINUE</p>').replace('data-message-author-role="assistant"','style="display:contents" aria-hidden="true" data-message-author-role="assistant"'));assert probe(signal=True)['signalReason']=='SIGNAL_LAST_TURN_USER';print('PASS hidden contents assistant rejected')
    load(fixtures[0][1]);assert probe(signal=False).get('signalId') is None;print('PASS manual mode no marker access')
    actual=page.evaluate('(request)=>{'+code+'\nreturn probePage(request);}',dict(action='send',key=url,signalId='a1',prompt='Pokračuj'));assert actual['reason']=='SIGNAL_CHANGED';assert page.evaluate('window.clicks')==0;print('PASS unmodified production guard rejects local origin')
    got=send();assert got['kind']=='sent',got;assert page.evaluate('window.clicks')==1;assert send()['kind']!='sent';assert page.evaluate('window.clicks')==1;print('PASS submit once and confirm new user turn')
    load(fixtures[0][1],'<button data-testid="stop-button">Stop</button>');assert send()['kind']=='busy';assert page.evaluate('window.clicks')==0;print('PASS generation prevents send')
    load(fixtures[0][1],'<div role="alertdialog">Confirm</div>');assert send()['kind']=='blocked';assert page.evaluate('window.clicks')==0;print('PASS confirmation prevents send')
    load(fixtures[0][1],'<div role="alert">Rate limit</div>');assert send()['kind']=='blocked';assert page.evaluate('window.clicks')==0;print('PASS alert prevents send')
    load(fixtures[0][1],ed=editor.replace('</textarea>','User draft</textarea>'));assert send()['reason']=='DRAFT_PRESENT';assert page.locator('textarea').input_value()=='User draft';print('PASS preserves draft')
    load(fixtures[0][1],script='<script>window.clicks=0</script>');assert send()['reason']=='SEND_UNAVAILABLE';assert page.evaluate('window.clicks')==0;print('PASS never forces disabled send button')
    load(reply('<p>AW_CONTINUE</p>','a2'));assert send()['reason']=='SIGNAL_CHANGED';assert page.evaluate('window.clicks')==0;print('PASS stale reservation rejected')
    load(fixtures[0][1],script=handler.replace("document.querySelector('main').append(d);",''));assert send()['reason']=='SEND_UNCERTAIN';assert page.evaluate('window.clicks')==1;print('PASS unconfirmed click is ambiguous')
    rich='<form onsubmit="return false"><div id="prompt-textarea" contenteditable="true" style="min-height:30px"></div><button type="button" data-testid="send-button" disabled>Send</button></form>'
    rich_handler=handler.replace("querySelector('textarea')","querySelector('[contenteditable]')").replace('ed.value','ed.innerText')
    load(fixtures[0][1],ed=rich,script=rich_handler);got=send();assert got['kind']=='sent',got;assert page.evaluate('window.clicks')==1;print('PASS contenteditable editor input and submit')
    # Reconstructed from the user-supplied Elements screenshot; user markup is synthetic.
    modern_user='<section><h4 data-conversation-role="user" class="sr-only">User</h4><div data-chatgpt-selection-message-id="u1">Test</div></section>'
    def modern_reply(body,id='a1',nested='a1'):
        return f'<section><h4 data-conversation-role="assistant" class="sr-only">Assistant</h4><div data-response-body="{id}"><div data-chatgpt-selection-message-id="{nested}">{body}</div></div><div class="turn-action-controls">Copy</div></section>'
    rendered='<p>Working.</p><p><span>AW_CONTINUE</span></p>'
    def modern_load(turns, first=modern_user, extra=''):
        page.set_content('<style>.sr-only{position:absolute;width:1px;height:1px;overflow:hidden}</style><main>'+first+turns+'</main>'+editor+extra)
    modern_cases=[
        ('screenshot layout',modern_reply(rendered),'a1'),
        ('later user',modern_reply(rendered)+modern_user.replace('u1','u2'),None),
        ('later assistant without marker',modern_reply(rendered)+modern_reply('<p>Finished.</p>','a2','a2'),None),
        ('quoted marker',modern_reply('<blockquote>AW_CONTINUE</blockquote>'),None),
        ('inconsistent ID',modern_reply(rendered,'a1','a2'),None),
        ('duplicate ID',modern_reply(rendered)+modern_reply(rendered),None),
        ('missing response body',modern_reply(rendered).replace('data-response-body','data-other-body'),None),
        ('hidden response',modern_reply(rendered).replace('data-response-body','hidden data-response-body'),None),
        ('mixed role metadata',modern_reply(rendered)+reply('<p>AW_CONTINUE</p>'),None),
        ('marker not last',modern_reply('<p>AW_CONTINUE</p><p>More.</p>'),None),
    ]
    for name,html,expected in modern_cases:
        modern_load(html);got=probe(signal=True);assert got.get('signalId')==expected,(name,got);print('PASS modern',name)
    modern_load(modern_reply(rendered),first='');assert probe(signal=True)['signalReason']=='SIGNAL_USER_TURN_MISSING';print('PASS modern missing user')
    modern_load(modern_reply(rendered),extra='<div role="alertdialog">Confirm</div>');assert probe(signal=True)['kind']=='blocked';print('PASS modern confirmation')
    # Local fixture reproducing the provided Slovak composer control label.
    sk_editor='<form onsubmit="return false"><textarea id="prompt-textarea"></textarea><div data-composer-trailing-controls><button type="button" aria-label="Odoslať" disabled>Send</button></div></form>'
    sk_handler=handler.replace('button[data-testid="send-button"]','button[aria-label="Odoslať"]')
    def sk_load(script, extra=''):
        page.goto("about:blank")
        page.set_content('<main>'+user+fixtures[0][1]+sk_editor+'</main>'+extra+script)
    sk_load(sk_handler); got=send(); assert got['kind']=='sent',got; assert page.evaluate('window.clicks')==1; print('PASS Slovak composer send control')
    sk_load('<script>window.clicks=0</script>'); got=send(); assert got['reason']=='SEND_UNAVAILABLE',got; assert page.evaluate('window.clicks')==0; print('PASS Slovak disabled control is not forced')
    sk_load(sk_handler,'<button aria-label="Odoslať">Unrelated</button>'); got=send(); assert got['kind']=='sent',got; assert page.evaluate('window.clicks')==1; print('PASS unrelated same-label control ignored')
    sk_load(sk_handler,'<div role="alertdialog">Confirm</div>'); assert send()['kind']=='blocked'; assert page.evaluate('window.clicks')==0; print('PASS Slovak control respects confirmation')
    # New user turn without its own ID, anchored to the prior stable assistant turn.
    modern_handler=handler.replace("d.dataset.messageAuthorRole='user';d.dataset.messageId='u'+(window.clicks+1);d.textContent=ed.value;", "const h=document.createElement('h4');h.dataset.conversationRole='user';h.textContent='User';const body=document.createElement('div');body.textContent=ed.value;d.append(h,body);")
    def modern_send_case(script):
        page.goto('about:blank');modern_load(modern_reply(rendered),extra=script)
        return send()
    got=modern_send_case(modern_handler);assert got['kind']=='sent',got;assert page.evaluate('window.clicks')==1;print('PASS modern user confirmation without user ID')
    got=modern_send_case(modern_handler.replace('body.textContent=ed.value','body.textContent="Other prompt"'));assert got['reason']=='SEND_UNCERTAIN',got;assert page.evaluate('window.clicks')==1;print('PASS unrelated user text does not confirm')
    got=modern_send_case(modern_handler.replace("h.dataset.conversationRole='user'","h.dataset.conversationRole='assistant'"));assert got['reason']=='SEND_UNCERTAIN',got;print('PASS wrong author does not confirm')
    got=modern_send_case(modern_handler.replace("document.querySelector('main').append(d);","document.querySelector('main').prepend(d);"));assert got['reason']=='SEND_UNCERTAIN',got;print('PASS earlier turn does not confirm')
    browser.close()
print(f'{len(fixtures)+40}/{len(fixtures)+40} synthetic signal/send scenarios passed')
