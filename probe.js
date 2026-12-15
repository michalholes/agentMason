// Isolated-world UI probe. Only the exact final marker, opaque turn ID and observational UI metadata leave the page.
// No message body is returned, stored, transmitted, or used to diagnose work blockers.
export function probePage(request=null){
 // This read-only request verifies the conversation identity in the page itself.
 const observingDraft=request?.action==='observeDraft';
 if(observingDraft||(request?.observeResponse===true&&request?.key)){
   try{const u=new URL(location.href),m=u.pathname.match(/(?:^|\/)c\/([a-zA-Z0-9-]+)\/?$/);
     if(u.origin!=='https://chatgpt.com'||!m||`https://chatgpt.com/c/${m[1]}`!==request.key)return {kind:'unknown',reason:'TAB_CHANGED'};
   }catch{return {kind:'unknown',reason:'TAB_CHANGED'};}
 }
 const visible=e=>!!e&&e.isConnected&&e.getClientRects().length>0&&getComputedStyle(e).visibility!=='hidden'&&getComputedStyle(e).display!=='none'&&!e.closest('[hidden],[aria-hidden="true"]');
 const pick=s=>[...document.querySelectorAll(s)].find(visible);
 const stopSelector='button[data-testid="stop-button"],button[data-testid="stop-generating-button"],button[aria-label="Stop generating"],button[aria-label="Stop streaming"],button[aria-label="Zastaviť generovanie"],button[aria-label="Zastaviť odpoveď"]';
 const sendSelector='button[data-testid="send-button"],button[data-testid="composer-send-button"],button[aria-label="Send prompt"],button[aria-label="Send message"],button[aria-label="Odoslať správu"],main [data-composer-trailing-controls] button[aria-label="Odoslať"]';
 // Preserve the exact existing blocking selector union. Classification is
 // observational only: a generic alert's purpose cannot be inferred safely.
 const alertDialogSelector='[role="alertdialog"]';
 const modalDialogSelector='[role="dialog"][aria-modal="true"]';
 const approvalSelector='button[data-testid="approve-button"],button[data-testid="confirm-button"],button[data-testid="allow-button"],button[aria-label="Approve"],button[aria-label="Allow once"],button[aria-label="Confirm"],button[aria-label="Povoliť"],button[aria-label="Potvrdiť"]';
 const alertSelector='[role="alert"]';
 const blocked=()=>pick([alertDialogSelector,modalDialogSelector,alertSelector,approvalSelector].join(','));
 // Prioritize explicit evidence over an ambiguous alert when both are visible.
 // No text, selector attributes, identifiers or DOM nodes leave the page.
 const classifyAlert=()=>{
   if(pick(alertDialogSelector))return {category:'blocking-dialog',blockingReason:'alert-dialog'};
   if(pick(modalDialogSelector))return {category:'blocking-dialog',blockingReason:'modal-dialog'};
   if(pick(approvalSelector))return {category:'approval-control',blockingReason:'explicit-approval-control'};
   if(pick(alertSelector))return {category:'alert',blockingReason:'ambiguous-alert'};
   return {category:'unknown',blockingReason:'unknown'};
 };
 const stop=pick(stopSelector),send=pick(sendSelector);
 if(blocked())return {kind:'blocked',reason:'UI_ALERT',alertObservation:classifyAlert()};
 if(stop&&!observingDraft)return {kind:'busy'};
 const editable='textarea,[contenteditable="true"],[contenteditable="plaintext-only"],[role="textbox"]';
 const explicit=[...document.querySelectorAll('#prompt-textarea,[data-testid="prompt-textarea"],[data-testid="composer-input"],[data-testid="composer-text-input"]')];
 const candidates=new Set();
 const isEditor=e=>e.matches(editable)&&!e.matches('input,[type="search"]')&&visible(e);
 for(const el of explicit){if(isEditor(el))candidates.add(el);for(const child of el.querySelectorAll(editable))if(isEditor(child))candidates.add(child);}
 if(!candidates.size){
   for(const el of document.querySelectorAll('main form .ProseMirror[contenteditable],main form [role="textbox"][contenteditable],main form textarea[name="prompt"],main form textarea[aria-label="Message ChatGPT"],main form textarea[aria-label="Správa pre ChatGPT"]'))if(isEditor(el))candidates.add(el);
   if(!candidates.size&&send){const form=send.closest('form');if(form)for(const el of form.querySelectorAll(editable))if(isEditor(el))candidates.add(el);}
 }
 const editors=[...candidates].filter(e=>![...candidates].some(other=>other!==e&&e.contains(other)));
 if(!editors.length)return {kind:'unknown',reason:'COMPOSER_MISSING'};
 if(editors.length!==1)return {kind:'unknown',reason:'COMPOSER_AMBIGUOUS'};
 const composer=editors[0];
 const usable=()=>visible(composer)&&!composer.closest('[aria-disabled="true"],fieldset[disabled],[inert]')&&!composer.disabled&&!composer.readOnly&&composer.getAttribute('contenteditable')!=='false'&&(composer.matches('textarea')||composer.isContentEditable);
 const value=()=>String(composer.value??composer.innerText??'').trim();
 if(!usable())return {kind:'blocked',reason:'COMPOSER_DISABLED'};
 if(value())return {kind:'blocked',reason:'DRAFT_PRESENT'};
 // Do not inspect transcript contents or continuation markers for paused observations.
 if(observingDraft)return {kind:stop?'busy':'idle',draftAbsent:true};
 const turnSelector='[data-message-author-role="user"],[data-message-author-role="assistant"]';
 // A display:contents role wrapper has no box, but its rendered text/children may be visible.
 const turnVisible=e=>{
   if(visible(e))return true;
   if(!e.isConnected||e.closest('[hidden],[aria-hidden="true"]')||getComputedStyle(e).display!=='contents'||getComputedStyle(e).visibility==='hidden')return false;
   const walker=document.createTreeWalker(e,NodeFilter.SHOW_TEXT);
   while(walker.nextNode()){
     const n=walker.currentNode,p=n.parentElement;
     if(!n.nodeValue.trim()||!p||p.closest('[hidden],[aria-hidden="true"]')||getComputedStyle(p).visibility==='hidden')continue;
     const r=document.createRange();r.selectNodeContents(n);if(r.getClientRects().length)return true;
   }
   return false;
 };
 // New transcript layout: the author is on a heading, and the response is its sibling.
 // Do not infer the role from marker text or assume alternating user/assistant turns.
 const headingSelector='main [data-conversation-role="user"],main [data-conversation-role="assistant"]';
 const headingPresent=e=>e.isConnected&&!e.closest('[hidden],[aria-hidden="true"],[inert]')&&getComputedStyle(e).display!=='none'&&getComputedStyle(e).visibility!=='hidden';
 const legacyPresent=()=>!!document.querySelector(turnSelector);
 const headingMode=()=>!legacyPresent()&&!!document.querySelector(headingSelector);
 const role=e=>e.getAttribute('data-message-author-role')||e.getAttribute('data-conversation-role');
 // Only explicit, control-bearing artifact widgets are UI chrome. A generic
 // link, a filename, an unknown wrapper, or actual prose is not excluded.
 const artifactWidget='[data-testid="artifact-card"],[data-testid="file-download-card"]';
 // Observed document resource rows: overlay preview button, sibling filename/
 // type metadata and a separate download control. Validate the whole group,
 // not just a CSS class; extra authored text invalidates the exemption.
 const resourceRow='span[class~="group/resource-row"]';
 const resourceOuter='div.mt-3.w-full.max-w-120';
 const resourceGroup=e=>{
   if(!e?.matches(resourceOuter)||!visible(e)||
     e.querySelector('[data-response-body],[data-message-content],.markdown,[data-conversation-role],[data-message-author-role]'))return false;
   const children=(n,count)=>n&&n.children.length===count&&
     [...n.childNodes].every(c=>c.nodeType!==Node.TEXT_NODE||!c.nodeValue.trim());
   const leaf=n=>!!n&&!n.children.length;
   if(!children(e,1))return false;
   const panel=e.firstElementChild;
   if(!panel.matches('div.flex.flex-col.overflow-hidden.border.rounded-2xl.bg-surface-elevated')||
     !panel.classList.contains('max-w-[min(100%,var(--resource-card-max-width,100%))]')||!children(panel,1))return false;
   const rows=panel.firstElementChild;
   if(!rows.matches('div.flex.flex-col.divide-y.divide-border-subtle')||!rows.children.length||!children(rows,rows.children.length))return false;
   return [...rows.children].every(row=>{
     if(!row.matches(resourceRow)||!children(row,2))return false;
     const [preview,meta]=row.children;
     if(!preview.matches('button[type="button"][aria-busy="false"].absolute.inset-0')||!leaf(preview)||preview.textContent.trim()||
       !meta.matches('span.pointer-events-none.items-center.text-start')||!children(meta,3))return false;
     const [icon,details,downloadBox]=meta.children;
     if(!icon.matches('svg.text-file-document[aria-hidden="true"]')||icon.textContent.trim()||
       !details.matches('span.flex.flex-col.min-w-0')||!children(details,2))return false;
     const [filename,labels]=details.children;
     if(!filename.matches('span.truncate.text-size-chat.font-medium[data-state]')||!leaf(filename)||
       !labels.matches('span.truncate.text-size-chat-sm.text-secondary')||!children(labels,2))return false;
     const [type,hover]=labels.children;
     if(!leaf(type)||!leaf(hover)||!hover.matches('span[data-markdown-copy="exclude"]')||
       !['Dokument','Document'].includes(type.textContent.trim())||
       !['Otvoriť súbor','Open file'].includes(hover.textContent.trim()))return false;
     const name=filename.textContent.trim(),label=preview.getAttribute('aria-label')||'';
     if(!name||/[\r\n]/.test(name)||!['Otvoriť ukážku súboru ','Open file preview ','Open preview of file '].some(prefix=>label===prefix+name))return false;
     if(!downloadBox.matches('span.absolute.end-3')||!children(downloadBox,1))return false;
     const holder=downloadBox.firstElementChild;
     if(!holder.matches('span.pointer-events-none')||!children(holder,1))return false;
     const download=holder.firstElementChild;
     return download.matches('button[type="button"][data-state]')&&
       ['Stiahnuť súbor','Download file'].includes(download.getAttribute('aria-label'))&&
       children(download,1)&&download.firstElementChild.matches('svg[aria-hidden="true"]')&&!download.textContent.trim();
   });
 };
 const resourceGroupFor=n=>{
   const row=n?.closest(resourceRow),group=row?.closest(resourceOuter);
   return resourceGroup(group)?group:null;
 };
 const artifactChrome=e=>{
   if(resourceGroup(e))return true;
   if(!e?.matches(artifactWidget)||!visible(e)||
     e.querySelector('[data-response-body],[data-message-content],.markdown,[data-conversation-role],[data-message-author-role]'))return false;
   const controlSelector='button,[role="button"],a[download]';
   if(![...e.querySelectorAll(controlSelector)].some(visible))return false;
   // Do not discard text outside the widget's controls, even in a labelled card.
   const walker=document.createTreeWalker(e,NodeFilter.SHOW_TEXT);
   while(walker.nextNode()){
     const n=walker.currentNode,p=n.parentElement;
     if(!p||!n.nodeValue.trim()||p.closest('[hidden],[aria-hidden="true"]')||getComputedStyle(p).visibility==='hidden')continue;
     const r=document.createRange();r.selectNodeContents(n);
     if(r.getClientRects().length&&!e.contains(p.closest(controlSelector)))return false;
   }
   return true;
 };
 const responseBody=e=>{
   let b=e.nextElementSibling;
   while(artifactChrome(b))b=b.nextElementSibling;
   if(!b?.hasAttribute('data-response-body')||!turnVisible(b))return null;
   // Do not guess which body is genuine if there are competing body siblings.
   for(let n=b.nextElementSibling;n;n=n.nextElementSibling){
     if(n.matches('[data-conversation-role],[data-message-author-role]')||n.querySelector('[data-conversation-role],[data-message-author-role]'))break;
     if(n.hasAttribute('data-response-body'))return null;
   }
   return b;
 };
 // In artifact-bearing heading layouts the recognized body is not necessarily
 // the whole assistant turn. Reject visible content after it unless it is
 // positively identified as control-only UI chrome. Include direct text nodes.
 const hasUnverifiedTail=body=>{
   const tail=[];
   for(let n=body.nextSibling;n;n=n.nextSibling){
     if(n.nodeType===Node.ELEMENT_NODE&&
       (n.matches('[data-conversation-role],[data-message-author-role]')||n.querySelector('[data-conversation-role],[data-message-author-role]')))break;
     tail.push(n);
   }
   const visibleText=n=>{
     const p=n.parentElement;
     if(!p||!n.nodeValue?.trim()||p.closest('[hidden],[aria-hidden="true"]')||
       getComputedStyle(p).visibility==='hidden')return false;
     const r=document.createRange();r.selectNodeContents(n);return r.getClientRects().length>0;
   };
   return tail.some(n=>{
     if(n.nodeType===Node.TEXT_NODE)return visibleText(n);
     if(n.nodeType!==Node.ELEMENT_NODE||artifactChrome(n))return false;
     // Only established action-control containers containing actual controls,
     // with no visible text outside them, are exempted.
     const actions=n.matches('.turn-action-controls')&&visible(n);
     const walker=document.createTreeWalker(n,NodeFilter.SHOW_TEXT);
     while(walker.nextNode()){
       const t=walker.currentNode;
       if(visibleText(t)&&!(actions&&n.contains(t.parentElement.closest('button,[role="button"]'))))return true;
     }
     return false;
   });
 };
 const messages=()=>headingMode()?[...document.querySelectorAll(headingSelector)].filter(headingPresent):[...document.querySelectorAll(turnSelector)].filter(e=>turnVisible(e)&&!e.parentElement?.closest(turnSelector));
 const validId=id=>typeof id==='string'&&/^[-\w:.]{1,200}$/.test(id);
 // The ID may be on the role element, its exclusive turn wrapper, or its content wrapper.
 // Do not infer identity from text or DOM position: persisted deduplication needs a stable ID.
 const turnId=turn=>{
   if(headingMode()){
     const body=role(turn)==='assistant'?responseBody(turn):turn.nextElementSibling;
     if(!body||!turnVisible(body)||body.matches('[data-conversation-role]'))return null;
     const identitySelector='[data-response-body],[data-message-id],[data-chatgpt-selection-message-id]';
     const nodes=[body,...body.querySelectorAll(identitySelector)];
     const ids=[...new Set(nodes.flatMap(e=>['data-response-body','data-message-id','data-chatgpt-selection-message-id'].map(a=>e.getAttribute(a))).filter(validId))];
     return ids.length===1?ids[0]:null;
   }
   const direct=turn.getAttribute('data-message-id');if(validId(direct))return direct;
   for(let p=turn.parentElement;p&&p!==document.body;p=p.parentElement){
     if([...p.querySelectorAll(turnSelector)].filter(e=>!e.parentElement?.closest(turnSelector)).length!==1)break;
     const id=p.getAttribute('data-message-id');if(validId(id))return id;
   }
   const ids=[...new Set([...turn.querySelectorAll('[data-message-id]')].filter(e=>visible(e)&&!e.closest('button,[role="button"],pre,code,blockquote,[role="alert"]')).map(e=>e.getAttribute('data-message-id')).filter(validId))];
   return ids.length===1?ids[0]:null;
 };
 // Diagnostic-only output. Resource label matching is local; no names, links,
 // contents or marker text are returned. Artifact indicators are not readiness.
 const responseObservation=()=>{
   const unknown={body:'unknown',artifact:'unknown'};
   if(request.key){
     try{const u=new URL(location.href),m=u.pathname.match(/(?:^|\/)c\/([a-zA-Z0-9-]+)\/?$/);
       if(u.origin!=='https://chatgpt.com'||!m||`https://chatgpt.com/c/${m[1]}`!==request.key)return unknown;
     }catch{return unknown;}
   }
   if(legacyPresent()&&document.querySelector(headingSelector))return unknown;
   const modern=headingMode();
   const structurallyVisible=e=>visible(e)||(
     e.isConnected&&!e.closest('[hidden],[aria-hidden="true"],[inert]')&&
     getComputedStyle(e).display==='contents'&&getComputedStyle(e).visibility!=='hidden'&&
     [...e.querySelectorAll('*')].some(visible));
   const roles=modern?[...document.querySelectorAll(headingSelector)].filter(headingPresent):
     [...document.querySelectorAll(turnSelector)].filter(e=>!e.parentElement?.closest(turnSelector)&&structurallyVisible(e));
   const last=roles.at(-1);
   if(!last||role(last)!=='assistant')return unknown;
   const body=modern?responseBody(last):last;
   // Inspect only the latest assistant's own region. In heading layouts,
   // following siblings belong to this heading only up to the next role.
   const roots=[];
   if(modern){
     for(let e=last.nextElementSibling;e;e=e.nextElementSibling){
       if(e.matches('[data-conversation-role],[data-message-author-role]')||e.querySelector('[data-conversation-role],[data-message-author-role]'))break;
       roots.push(e);
     }
   }else roots.push(last);
   // Explicit structural hints only; a new/unsupported UI may yield unknown.
   const selector='a[download],a[href^="sandbox:/mnt/data/"],[data-testid="artifact-card"],[data-testid="file-download-card"],'+resourceRow;
   const observed=roots.some(e=>[...(e.matches(selector)?[e]:[]),...e.querySelectorAll(selector)].some(n=>visible(n)&&(!n.matches(resourceRow)||!!resourceGroupFor(n))));
   return {body:body?'observed':'missing',artifact:observed?'observed':body?'not-observed':'unknown'};
 };
 const markerText='AW_CONTINUE';
 const quoted='pre,code,blockquote,q,[role="alert"],[role="alertdialog"],button,[role="button"],nav,'+artifactWidget+','+resourceRow;
 // A final standalone response paragraph may be followed by explicit download
 // chrome. Never accept a marker inside a widget or ignore subsequent prose.
 const trailingArtifactMarker=roots=>{
   const nodes=[];
   for(const root of roots){
     const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
     while(walker.nextNode()){
       const n=walker.currentNode,p=n.parentElement;
       if(!p||!n.nodeValue.trim()||p.closest('[hidden],[aria-hidden="true"]')||getComputedStyle(p).visibility==='hidden')continue;
       const range=document.createRange();range.selectNodeContents(n);
       if(range.getClientRects().length)nodes.push(n);
     }
   }
   let i=nodes.length-1,skipped=false;
   for(;i>=0;i--){
     // The verified resource group includes non-control filename/type metadata.
     // Only nodes inside that exact validated row/group may be skipped.
     if(resourceGroupFor(nodes[i].parentElement)){skipped=true;continue;}
     const card=nodes[i].parentElement.closest(artifactWidget);
     if(!artifactChrome(card))break;
     // Only skip text belonging to the widget's visible controls, never prose.
     const control=nodes[i].parentElement.closest('button,[role="button"],a[download]');
     if(!control||!card.contains(control))return false;
     skipped=true;
   }
   if(!skipped||i<0)return false;
   const candidate=nodes[i].parentElement.closest('p,div');
   if(!candidate||!roots.some(root=>root.contains(candidate))||!visible(candidate)||
     candidate.closest(quoted)||!['block','flow-root'].includes(getComputedStyle(candidate).display)||
     candidate.innerText.trim()!==markerText)return false;
   const lineNodes=nodes.slice(0,i+1).filter(n=>candidate.contains(n));
   if(!lineNodes.length||lineNodes.some(n=>n.parentElement.closest(quoted)))return false;
   return true;
 };
 const marker=()=>{
   if(legacyPresent()&&document.querySelector(headingSelector))return {id:null,reason:'SIGNAL_MIXED_ROLE_METADATA'};
   const turns=messages(),last=turns.at(-1);
   if(!legacyPresent()&&!headingMode())return {id:null,reason:'SIGNAL_ROLE_METADATA_MISSING'};
   if(!last)return {id:null,reason:'SIGNAL_NO_VISIBLE_TURNS'};
   if(role(last)!=='assistant')return {id:null,reason:'SIGNAL_LAST_TURN_USER'};
   if(!turns.some(e=>role(e)==='user'))return {id:null,reason:'SIGNAL_USER_TURN_MISSING'};
   const modernBody=headingMode()?responseBody(last):null;
   if(headingMode()&&!modernBody)return {id:null,reason:'SIGNAL_RESPONSE_BODY_MISSING'};
   if(modernBody){
     // Apply the additional tail check to every artifact-associated layout,
     // including cards before, within or after the body.
     let artifact=!!modernBody.querySelector(artifactWidget+','+resourceRow);
     for(let e=last.nextElementSibling;e;e=e.nextElementSibling){
       if(e.matches('[data-conversation-role],[data-message-author-role]')||e.querySelector('[data-conversation-role],[data-message-author-role]'))break;
       if(e.matches(artifactWidget+','+resourceRow)||e.querySelector(artifactWidget+','+resourceRow))artifact=true;
     }
     if(artifact&&hasUnverifiedTail(modernBody))return {id:null,reason:'SIGNAL_MISSING'};
   }
   const bodies=modernBody?[modernBody]:[...last.querySelectorAll('.markdown,[data-message-content]')].filter(visible);
   // Outermost content containers prevent counting nested markdown wrappers twice.
   const roots=bodies.filter(e=>!bodies.some(other=>other!==e&&other.contains(e)));
   if(!roots.length)roots.push(last);
   // Legacy layouts can place resource cards outside the markdown root. Keep
   // the authored tail check across every enclosing wrapper up to the role.
   if(!modernBody&&last.querySelector(resourceRow)){
     let r=roots.at(-1);
     while(r&&r!==last&&last.contains(r)){
       if(hasUnverifiedTail(r))return {id:null,reason:'SIGNAL_MISSING'};
       r=r.parentElement;
     }
   }
   const text=roots.map(e=>e.innerText||'').join('\n');
   const tail=text.split(/\r?\n/).map(line=>line.trim()).filter(Boolean).at(-1);
   // grep -x equivalent, restricted to the final nonempty visible line of the latest assistant turn.
   const artifactTail=tail!==markerText&&trailingArtifactMarker(roots);
   if(tail!==markerText&&!artifactTail)return {id:null,reason:'SIGNAL_MISSING'};
   // Reject markers rendered by quotations, code samples or controls, even in nested wrappers.
   let suffix='';let unsafe=false;
   for(const root of roots.slice().reverse()){
     const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);const nodes=[];
     while(walker.nextNode())nodes.push(walker.currentNode);
     for(const node of nodes.reverse()){
       const parent=node.parentElement;if(!parent||!node.nodeValue.trim()||parent.closest('[hidden],[aria-hidden="true"]')||getComputedStyle(parent).visibility==='hidden')continue;
       const range=document.createRange();range.selectNodeContents(node);if(!range.getClientRects().length)continue;
       const chunk=node.nodeValue.trimEnd();
       if(parent.closest(quoted))unsafe=true;
       suffix=chunk+suffix;if(suffix.length>=markerText.length)break;
     }
     if(suffix.length>=markerText.length)break;
   }
   if(!artifactTail&&(unsafe||!suffix.endsWith(markerText)))return {id:null,reason:'SIGNAL_NOT_PLAIN'};
   const id=turnId(last);
   if(!id||turns.filter(e=>turnId(e)===id).length!==1)return {id:null,reason:'SIGNAL_ID_MISSING'};
   return {id};
 };
 // Only inspect the opt-in marker for agents using the signal protocol.
 const detected=request?.signal===true||request?.action==='send'?marker():{id:null};
 const signalId=detected.id;
 if(request?.action!=='send'){
   let observation;
   if(request?.observeResponse===true){
     try{observation=responseObservation();}catch{observation={body:'unknown',artifact:'unknown'};}
   }
   return {kind:'idle',diagnosticCount:messages().length,sendVisible:!!send,signalId,...(detected.reason?{signalReason:detected.reason}:{}),...(observation?{responseObservation:observation}:{})};
 }
 const sameChat=()=>{try{const u=new URL(location.href),m=u.pathname.match(/(?:^|\/)c\/([a-zA-Z0-9-]+)\/?$/);return u.origin==='https://chatgpt.com'&&!!m&&`https://chatgpt.com/c/${m[1]}`===request.key;}catch{return false;}};
 const fail=reason=>({kind:'not_sent',reason});
 const prompt=typeof request.prompt==='string'?request.prompt.trim():'';
 if(!sameChat()||!signalId||signalId!==request.signalId||!prompt)return fail('SIGNAL_CHANGED');
 // The browser control is the only supported submission route. Never approve a dialog,
 // re-enable a disabled control, use an internal endpoint, or bypass a quota.
 const button=()=>{const bs=[...document.querySelectorAll(sendSelector)].filter(visible);return bs.length===1?bs[0]:null;};
 const sendable=b=>b&&!b.disabled&&b.getAttribute('aria-disabled')!=='true'&&!b.closest('[inert],fieldset[disabled]')&&b.getAttribute('type')!=='reset';
 const userIds=()=>new Set(messages().filter(e=>role(e)==='user').map(turnId).filter(Boolean));
 const before=userIds();
 const sleep=ms=>new Promise(r=>setTimeout(r,ms));
 return (async()=>{
   if(!sameChat()||blocked()||pick(stopSelector)||!usable()||value()||marker().id!==signalId)return fail('UI_CHANGED');
   composer.focus({preventScroll:true});
   if(composer.matches('textarea')){
     const setter=Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')?.set;if(!setter)return fail('EDITOR_UNSUPPORTED');
     setter.call(composer,prompt);composer.dispatchEvent(new Event('input',{bubbles:true}));
   }else{
     const sel=window.getSelection();if(!sel)return fail('EDITOR_UNSUPPORTED');const range=document.createRange();range.selectNodeContents(composer);sel.removeAllRanges();sel.addRange(range);
     if(!document.execCommand('insertText',false,prompt))return fail('EDITOR_INSERT_FAILED');
   }
   // Allow the site's input event to update its own send control; do not override it.
   let b=null;for(let i=0;i<10;i++){if(!sameChat()||blocked()||pick(stopSelector)||!usable()||value()!==prompt||marker().id!==signalId)return fail('UI_CHANGED');b=button();if(sendable(b))break;await sleep(100);}
   if(!sendable(b)||button()!==b||!sameChat()||blocked()||pick(stopSelector)||!usable()||value()!==prompt||marker().id!==signalId)return fail('SEND_UNAVAILABLE');
   b.click();
   // Confirm with visible transcript evidence, never merely a click, empty draft or stop button.
   // Some transcript layouts omit the ID on the new user turn. In that case the
   // stable preceding assistant ID + explicit user role + exact prompt are required.
   const confirmedUserTurn=()=>{
     if(legacyPresent()&&document.querySelector(headingSelector))return false;
     const turns=messages();
     const anchors=turns.filter(e=>role(e)==='assistant'&&turnId(e)===signalId);
     if(anchors.length!==1)return false;
     const next=turns[turns.indexOf(anchors[0])+1];
     if(!next||role(next)!=='user')return false;
     const body=headingMode()?next.nextElementSibling:next;
     if(!body||body.matches('[data-conversation-role]')||!turnVisible(body))return false;
     if(body.querySelector('[data-conversation-role],[data-message-author-role]'))return false;
     if(String(body.innerText||'').trim()!==prompt)return false;
     const id=turnId(next);
     return !id||!before.has(id);
   };
   for(let i=0;i<30;i++){if(!sameChat()||blocked())return fail('SEND_UNCERTAIN');if(confirmedUserTurn())return {kind:'sent'};await sleep(100);}
   return fail('SEND_UNCERTAIN');
 })();
}
