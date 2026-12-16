import {attachModelPreferences} from './model-preferences-ui.js';
import {attachIntelligence} from './intelligence-ui.js';
import {isArchived,canArchive,isAvailabilityArchived,canPauseAvailability} from './archive.js';
import {filterDashboardRows} from './dashboard-query.js';
import {syncReviewFields,collectSyncChoices} from './sync-review-ui.js';
import {DRIVE_ORIGIN} from './drive-account.js';
import {patternForPrefix,prefixFromPattern,unknownPrefixSuggestions,suggestedProfile,newProfileDraft,observedPackageIds} from './profile-prefixes.js';
import {projectNameHint,searchProfile,proposedProfile,discoveryMappings} from './profile-discovery-flow.js';
import {isEncryptedBackup} from './encrypted-backup.js';
import {checkRelease,checkTestBuild,installedBuild,downloadCandidate} from './version-check.js';
import {nativeRequest,nativeAvailable,buildMatches} from './native-update.js';
import {PROFILE_FIELDS,fieldValues,editProfileFields} from './profile-editor.js';
import {chatKey,config,isGithubStopped} from './core.js';
import {profile,projectId,isGeneralProfile,GENERAL_PROFILE_TEMPLATE} from './profiles.js';
import {agentDisplay,conversationTab,updateTitleCache,TITLE_CACHE_KEY} from './display.js';
let titleCache={},titleCacheLoaded=false;
const DISMISSED_PREFIXES_KEY='dismissedProfilePrefixes';let dismissedPrefixes=[],dismissedPrefixesLoaded=false;
const $=id=>document.getElementById(id);let snapshot=null,editing=null,loading=null;
const sk={subtitle:'Lokálny dohľad nad pracovnými konverzáciami',system:'Podľa systému',light:'Svetlý',dark:'Tmavý',agents:'Sledované konverzácie',add:'Pridať konverzáciu',check:'Skontrolovať teraz',all:'Všetci agenti:',agent:'Konverzácia',state:'Stav / GitHub',mode:'Režim',cycles:'Cykly',activity:'Posledná aktivita',sent:'Posledné odoslanie',controls:'Ovládanie',empty:'Zatiaľ nesledujete žiadnu konverzáciu.',reviewHint:'Po ukončení generovania a kontrole GitHubu rozšírenie upozorní na pripravený cyklus. Odpoveď skontrolujte a pokyn odošlite v konverzácii. Automatické odoslanie bez kontroly nie je v tejto verzii implementované.',tokenHint:'Pre súkromné repozitáre použite fine-grained token s právami Contents: Read-only a Issues: Read-only. Token sa ukladá lokálne v Chrome, nie je šifrovaný. Verejné repozitáre môžu fungovať bez tokenu.',saveToken:'Uložiť token',deleteToken:'Odstrániť token',history:'História udalostí',clear:'Vymazať históriu',time:'Čas',event:'Udalosť',conversation:'Konverzácia',name:'Rola / vlastné označenie',package:'Identifikátor balíka',prompt:'Pokyn na pokračovanie',interval:'Interval kontroly (s, min. 30)',delay:'Odstup (s)',maxCycles:'Max. cyklov (0 = bez limitu)',ghEnabled:'Zapnúť kontrolu GitHubu',repo:'Repozitár',branch:'Vetva (prázdne = predvolená)',issue:'Issue číslo',path:'Cesta JSON',collection:'Cesta kolekcie v JSON (bodky)',idField:'Pole identifikátora',statusField:'Pole stavu',dependencyField:'Pole závislostí',readyMap:'Stavy pokračovania (čiarky)',waitMap:'Stavy čakania (čiarky)',stopMap:'Stavy zastavenia (čiarky)',autoResume:'Pokračovať po splnení závislostí pri WAITING',save:'Uložiť',edit:'Upraviť',open:'Otvoriť',remove:'Odobrať',prepare:'Pripraviť pokyn',confirmSent:'Potvrdiť odoslanie',cancel:'Zrušiť prípravu',total:'Sledované',running:'Aktívne',ready:'Pripravené',paused:'Pozastavené',stored:'Token uložený',notStored:'Bez tokenu',copied:'Pokyn skopírovaný. Skontrolujte odpoveď a vložte ho do konverzácie.',removeQ:'Odobrať sledovanie tejto konverzácie?',clearQ:'Vymazať históriu?',noTabs:'Žiadne ďalšie otvorené konverzácie.',sentQ:'Potvrdzujete, že ste pokyn skutočne odoslali?'};
const en={subtitle:'Local oversight of work conversations',system:'System',light:'Light',dark:'Dark',agents:'Tracked conversations',add:'Add conversation',check:'Check now',all:'All agents:',agent:'Conversation',state:'State / GitHub',mode:'Mode',cycles:'Cycles',activity:'Last activity',sent:'Last send',controls:'Controls',empty:'No conversations tracked.',reviewHint:'After generation and GitHub checks, the extension notifies you. Review the reply and send the prompt in the conversation. Unattended submission is not implemented in this version.',tokenHint:'For private repositories use a fine-grained token with Contents: Read-only and Issues: Read-only. Stored locally in Chrome, not encrypted. Public repositories may work without a token.',saveToken:'Save token',deleteToken:'Remove token',history:'Event history',clear:'Clear history',time:'Time',event:'Event',conversation:'Conversation',name:'Role / custom label',package:'Package ID',prompt:'Continuation prompt',interval:'Check interval (s, min. 30)',delay:'Delay (s)',maxCycles:'Max cycles (0 = unlimited)',ghEnabled:'Enable GitHub checks',repo:'Repository',branch:'Branch (empty = default)',issue:'Issue number',path:'JSON path',collection:'JSON collection path (dots)',idField:'ID field',statusField:'Status field',dependencyField:'Dependencies field',readyMap:'Continue statuses (comma-separated)',waitMap:'Wait statuses (comma-separated)',stopMap:'Stop statuses (comma-separated)',autoResume:'Continue when WAITING dependencies are satisfied',save:'Save',edit:'Edit',open:'Open',remove:'Remove',prepare:'Prepare prompt',confirmSent:'Confirm sent',cancel:'Cancel preparation',total:'Tracked',running:'Running',ready:'Ready',paused:'Paused',stored:'Token stored',notStored:'No token',copied:'Prompt copied. Review the response and paste the prompt into the conversation.',removeQ:'Remove this tracked conversation?',clearQ:'Clear event history?',noTabs:'No additional open conversations.',sentQ:'Confirm you actually sent the prompt?'};
Object.assign(sk,{historyAgent:'Agent / balík',autoAdd:'Automaticky pridať',profiles:'Projektové profily',scan:'Vyhľadať konverzácie',selectAll:'Vybrať všetky dostupné',addSelected:'Pridať vybrané',profileNew:'Nový profil',profileHint:'Upravte nastavenia profilu v JSON. Projekt ID je voliteľné. Nové konverzácie sa pridajú zastavené.',scanning:'Načítavam GitHub…',noProfiles:'Najprv vytvorte profil.',CONVERSATION_DUPLICATE:'Konverzácia už sledovaná',PACKAGE_DUPLICATE:'Balík už sledovaný alebo rozpoznaný',ID_NOT_UNIQUE:'Nejednoznačný identifikátor v názve',PACKAGE_NOT_UNIQUE:'Balík nenájdený alebo duplicitný v JSON',TERMINAL:'Koncový stav – nepridáva sa',UNKNOWN_STATUS:'Neznámy stav',eligible:'Možno pridať',added:'Pridané',noCandidates:'Žiadne zodpovedajúce karty.'});
Object.assign(en,{historyAgent:'Agent / package',autoAdd:'Auto-add',profiles:'Project profiles',scan:'Scan conversations',selectAll:'Select all available',addSelected:'Add selected',profileNew:'New profile',profileHint:'Edit profile settings in JSON. Project ID is optional. New conversations are added stopped.',scanning:'Reading GitHub…',noProfiles:'Create a profile first.',CONVERSATION_DUPLICATE:'Conversation already tracked',PACKAGE_DUPLICATE:'Package already tracked or detected',ID_NOT_UNIQUE:'Ambiguous identifier in title',PACKAGE_NOT_UNIQUE:'Package missing or duplicated in JSON',TERMINAL:'Terminal status – not added',UNKNOWN_STATUS:'Unknown status',eligible:'Available to add',added:'Added',noCandidates:'No matching tabs.'});
Object.assign(sk,{autoContinue:'Automaticky pokračovať pri signáli AW_CONTINUE',reviewHint:'Automatický režim pokračuje iba po samostatnom signáli AW_CONTINUE v poslednej odpovedi a úspešnej kontrole GitHubu (ak je zapnutá). Bez signálu čaká. Manuálny režim zostáva dostupný.',signalMode:'AW_CONTINUE',manualMode:'Manuálny režim'});
Object.assign(en,{autoContinue:'Automatically continue on AW_CONTINUE',reviewHint:'Automatic mode requires the standalone AW_CONTINUE marker in the latest reply and a successful GitHub check (if enabled). Without the marker it waits. Manual mode remains available.',signalMode:'AW_CONTINUE',manualMode:'Manual mode'});
Object.assign(sk,{profileAutoRegister:'Automaticky pridávať nové konverzácie',profileAutoStart:'Automaticky spustiť monitorovanie',registrationHint:'Vyžaduje konkrétne ID projektu. Pri automatickom štarte sa balíky pridávajú až po stave READY alebo ACTIVE podľa mapovania profilu. Agenti zastavení GitHubom sa môžu obnoviť samostatne po opätovnom otvorení balíka.',registrationSummary:'Automatická registrácia – aktívne profily',profileHint:'Upravte nastavenia profilu v JSON. Jednotlivo pridané konverzácie sú zastavené. Hromadné pridanie rešpektuje automatický štart profilu.'});
Object.assign(en,{profileAutoRegister:'Automatically add new conversations',profileAutoStart:'Automatically start monitoring',registrationHint:'Requires a specific project ID. With auto-start, packages are added only once their mapped state is READY or ACTIVE. GitHub-stopped agents can resume separately when their package is explicitly reopened.',registrationSummary:'Automatic registration – enabled profiles',profileHint:'Edit profile settings in JSON. Individually added conversations are stopped. Bulk addition respects profile auto-start.'});
Object.assign(sk,{pendingDiscoveryTitle:'Rozpoznané, zatiaľ nezaradené',pendingDiscoveryHint:'Tieto konverzácie nie sú aktívni agenti. Zobrazuje sa výsledok poslednej kontroly registrácie.',pendingDiscoveryReason:'Dôvod nezaradenia',pendingDiscoveryChecked:'Posledná kontrola registrácie',AWAITING_READY_STATUS:'Čaká na stav povoľujúci automatický štart',PROFILE_READ_FAILED:'Nepodarilo sa načítať alebo spracovať projektový JSON',GITHUB_CHECK_FAILED:'Kontrola GitHubu nebola úspešná',ISSUE_CLOSED:'Issue je uzavreté',GH_STOP:'Stav zastavenia na GitHube',GH_WAIT:'GitHub zatiaľ nepovoľuje štart',GH_UNKNOWN:'Neznámy stav na GitHube',DEPENDENCIES:'Nesplnené závislosti',DEPENDENCY_FORMAT:'Neplatný formát závislostí'});
Object.assign(en,{pendingDiscoveryTitle:'Discovered, not yet registered',pendingDiscoveryHint:'These conversations are not active agents. Results reflect the last registration scan.',pendingDiscoveryReason:'Reason not registered',pendingDiscoveryChecked:'Last registration scan',AWAITING_READY_STATUS:'Waiting for an explicit auto-start status',PROFILE_READ_FAILED:'Could not read or process the project JSON',GITHUB_CHECK_FAILED:'GitHub check failed',ISSUE_CLOSED:'Issue is closed',GH_STOP:'GitHub stop status',GH_WAIT:'GitHub does not allow start yet',GH_UNKNOWN:'Unknown GitHub status',DEPENDENCIES:'Unmet dependencies',DEPENDENCY_FORMAT:'Invalid dependency format'});
Object.assign(sk,{settingsHeading:'Nastavenia',backToConversations:'Späť na konverzácie'});
Object.assign(en,{settingsHeading:'Settings',backToConversations:'Back to conversations'});
const tr=k=>(snapshot?.language==='en'?en:sk)[k]||k;
Object.assign(sk,{developerMode:'Vývojársky režim',developerPending:'Podrobnosti na kontrolu',developerSaveFailed:'Nepodarilo sa uložiť vývojársky režim.'});
Object.assign(en,{developerMode:'Developer mode',developerPending:'Details to review',developerSaveFailed:'Could not save developer mode.'});
// Separate local UI preference: never part of the watchdog or portable configuration.
const DEVELOPER_MODE_KEY='dashboardDeveloperMode';
let developerMode=false,developerModeLoaded=false,developerModeSaving=false,prefixSuggestionCount=0;
function renderDeveloperMode(){
  $('developerFooter').hidden=$('developerSections').hidden=!developerMode;
  $('developerToggle').setAttribute('aria-pressed',String(developerMode));
  $('developerToggle').disabled=!developerModeLoaded;
  $('developerToggle').setAttribute('aria-disabled',String(developerModeSaving));
  $('developerToggle').setAttribute('aria-label',tr('developerMode'));
  const health=snapshot?.githubHealth||{};
  const pending=[
    prefixSuggestionCount?tr('prefixSuggestions')+': '+prefixSuggestionCount:'',
    snapshot?.pendingDiscovery?.length?tr('pendingDiscoveryTitle')+': '+snapshot.pendingDiscovery.length:'',
    health.lastError?tr('githubError'):'',
    health.backoffUntil>Date.now()?tr('githubBackoff'):''
  ].filter(Boolean);
  const indicator=$('developerPending');
  indicator.hidden=developerMode||!pending.length;
  indicator.textContent=indicator.hidden?'':tr('developerPending');
  indicator.title=pending.join(' · ');
  $('developerToggle').title=indicator.hidden?'':pending.join(' · ');
}
$('developerToggle').onclick=async()=>{
  if(!developerModeLoaded||developerModeSaving)return;
  const previous=developerMode;
  developerMode=!previous;
  developerModeSaving=true;
  renderDeveloperMode();
  try{await chrome.storage.local.set({[DEVELOPER_MODE_KEY]:developerMode});}
  catch{developerMode=previous;notice(tr('developerSaveFailed'));}
  finally{developerModeSaving=false;renderDeveloperMode();}
};

function renderSettingsToggle(){
  const open=!$('settingsView').hidden;
  $('developerToggle').hidden=open;
  $('settingsToggle').setAttribute('aria-expanded',String(open));
  $('settingsToggleLabel').textContent=tr(open?'backToConversations':'settingsHeading');
}
$('settingsToggle').onclick=()=>{
  const open=$('settingsView').hidden;
  $('settingsView').hidden=!open;
  $('conversationView').hidden=open;
  renderSettingsToggle();
  if(open)$('settingsHeading').focus({preventScroll:true});
  else $('settingsToggle').focus({preventScroll:true});
  window.scrollTo(0,0);
};

const states={STOPPED:'Zastavený',PAUSED:'Pozastavený',CHECKING:'Kontrola',GENERATING:'Generuje',WAITING:'Čaká',UNKNOWN:'Neznámy',MISSING:'Karta nedostupná',READY:'Pripravený',REVIEW:'Na kontrolu',COOLDOWN:'Časový odstup',AWAITING_GENERATION:'Čaká na novú odpoveď',SENDING:'Odosiela',running:'Aktívny',paused:'Pozastavený',stopped:'Vypnutý'};
const st=x=>snapshot?.language==='en'?(x==='AWAITING_GENERATION'?'Waiting for a new response':x):states[x]||x;
async function call(type,rest={}){const r=await chrome.runtime.sendMessage({type,...rest});if(!r?.ok)throw Error(r?.error||'No response');return r.data;}
function notice(text){$('notice').hidden=false;$('notice').textContent=text;}
function node(tag,text,cls){const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;}
function btn(text,fn,disabled=false){const b=node('button',text);b.disabled=disabled;b.onclick=()=>run(fn);return b;}
const time=t=>t?new Date(t).toLocaleString(snapshot?.language==='en'?'en-GB':'sk-SK'):'—';
async function run(fn){try{await fn();await refresh();}catch(e){notice(e.message);}}
function renderPendingDiscovery(){
  const rows=snapshot.pendingDiscovery||[];
  $('pendingDiscoveryPanel').hidden=rows.length===0;
  $('pendingDiscoveryCount').textContent=String(rows.length);
  $('pendingDiscoveryCheckedAt').textContent=tr('pendingDiscoveryChecked')+': '+time(snapshot.pendingDiscoveryCheckedAt);
  $('pendingDiscoveryRows').replaceChildren(...rows.map(p=>{
    const row=node('tr'),name=node('td',null,'conversation-name'),why=node('td');
    name.append(node('strong',p.title),node('small',p.packageId));
    why.append(node('span',tr(p.reason),'tag wait'));
    if(tr(p.reason)!==p.reason)why.append(node('small',p.reason));
    row.append(name,node('td',p.profileName),node('td',p.status||'—'),why);
    return row;
  }));
}
// Grouping is presentation-only; never change agent identity or configuration.
const collapsedProjects=new Set();
const expandedStatuses=new Set();
Object.assign(sk,{unassignedProject:'Bez jednoznačného projektového profilu'});
Object.assign(en,{unassignedProject:'No unambiguous project profile'});
function groupAgents(agents,profiles,tabs){
  const groups=new Map();
  for(const agent of agents){
    const tab=conversationTab(agent,tabs);
    const project=projectId(tab?.url||agent.url)||projectId(agent.url);
    if(localManual(agent)&&!project){const key='local-manual';if(!groups.has(key))groups.set(key,{key,name:tr('localManual'),agents:[]});groups.get(key).agents.push(agent);continue;}
    const repo=String(agent.config?.github?.repo||'').trim().toLowerCase();
    const exact=profiles.filter(p=>project&&p.project===project);
    const candidates=exact.length?exact:profiles.filter(p=>repo&&String(p.github?.repo||'').trim().toLowerCase()===repo&&(!project||!p.project||p.project===project));
    const match=candidates.length===1?candidates[0]:exact.length>1&&repo?exact.filter(p=>String(p.github?.repo||'').trim().toLowerCase()===repo):null;
    const profile=Array.isArray(match)?(match.length===1?match[0]:null):match;
    const key=profile?'profile:'+profiles.indexOf(profile):'unassigned';
    const stableKey=profile?.id?'profile:'+profile.id:key;
    if(!groups.has(stableKey))groups.set(stableKey,{key:stableKey,name:profile?.name||'',agents:[]});
    groups.get(stableKey).agents.push(agent);
  }
  return [...groups.values()].sort((a,b)=>Number(a.key==='unassigned')-Number(b.key==='unassigned'));
}
Object.assign(sk,{dashboardSearch:'Vyhľadať',dashboardProject:'Projekt',dashboardStatus:'Stav',dashboardSort:'Triedenie',dashboardReset:'Zrušiť filtre',dashboardAll:'Všetky',dashboardMatches:'Zobrazené',activityDesc:'Aktivita – najnovšia',activityAsc:'Aktivita – najstaršia',cyclesDesc:'Cykly – zostupne',cyclesAsc:'Cykly – vzostupne',nameAsc:'Názov A–Z',nameDesc:'Názov Z–A'});
Object.assign(en,{dashboardSearch:'Search',dashboardProject:'Project',dashboardStatus:'Status',dashboardSort:'Sort',dashboardReset:'Reset filters',dashboardAll:'All',dashboardMatches:'Showing',activityDesc:'Activity – newest',activityAsc:'Activity – oldest',cyclesDesc:'Cycles – descending',cyclesAsc:'Cycles – ascending',nameAsc:'Name A–Z',nameDesc:'Name Z–A'});
Object.assign(sk,{archiveView:'Zobraziť archív',archiveCount:'Archivované',archive:'Archivovať',restore:'Obnoviť z archívu',archiveEmpty:'Archív je prázdny.',archivedOn:'Archivované',ARCHIVED:'Archivované',AUTO_ARCHIVED_UNAVAILABLE:'Automaticky archivované – karta nedostupná'});
Object.assign(en,{archiveView:'Show archive',archiveCount:'Archived',archive:'Archive',restore:'Restore from archive',archiveEmpty:'The archive is empty.',archivedOn:'Archived',ARCHIVED:'Archived',AUTO_ARCHIVED_UNAVAILABLE:'Automatically archived – tab unavailable'});
Object.assign(sk,{soundSettings:'Zvukové upozornenia',soundGithub:'Problémy GitHubu',soundTab:'Problémy kariet',soundMonitoring:'Problémy monitorovania',soundHint:'Voliteľný systémový zvuk pri novom probléme; závisí od nastavení Chrome a systému.',saveSound:'Uložiť zvuky'});
Object.assign(en,{soundSettings:'Sound alerts',soundGithub:'GitHub issues',soundTab:'Tab issues',soundMonitoring:'Monitoring issues',soundHint:'Optional system sound for a new issue; depends on Chrome and OS settings.',saveSound:'Save sound settings'});
$('showArchive').onchange=()=>{if(snapshot)render();};
function refreshFilterOptions(select,entries){
  const value=select.value;
  const previousLabel=select.selectedOptions[0]?.textContent||value;
  const unique=new Map(entries);
  if(value&&!unique.has(value))unique.set(value,previousLabel);
  const desired=[['',tr('dashboardAll')],...unique];
  if(JSON.stringify([...select.options].map(o=>[o.value,o.textContent]))===JSON.stringify(desired))return;
  select.replaceChildren(...desired.map(([key,label])=>{const o=node('option',label);o.value=key;return o;}));
  select.value=value;
}
function queryAgents(agents){
  const groups=groupAgents(agents,snapshot.profiles,snapshot.tabs);
  const rows=groups.flatMap(g=>g.agents.map(agent=>({agent,display:agentDisplay(agent,snapshot.tabs,snapshot.profiles,titleCache),projectKey:g.key,projectName:g.name||tr('unassignedProject'),stateLabel:st(agent.state)})));
  refreshFilterOptions($('dashboardProject'),groups.map(g=>[g.key,g.name||tr('unassignedProject')]));
  refreshFilterOptions($('dashboardStatus'),[...new Set(agents.flatMap(a=>[a.state,a.githubState?.status]).filter(Boolean))].sort().map(key=>[key,st(key)]));
  const result=filterDashboardRows(rows,{query:$('dashboardSearch').value,project:$('dashboardProject').value,status:$('dashboardStatus').value,sort:$('dashboardSort').value},snapshot.language);
  $('dashboardMatchCount').textContent=tr('dashboardMatches')+': '+result.length+' / '+agents.length;
  return result.map(r=>r.agent);
}
$('dashboardSearch').addEventListener('input',()=>{if(snapshot)render();});
for(const id of ['dashboardProject','dashboardStatus','dashboardSort'])$(id).addEventListener('change',()=>{if(snapshot)render();});
$('dashboardReset').onclick=()=>{for(const id of ['dashboardSearch','dashboardProject','dashboardStatus'])$(id).value='';$('dashboardSort').value='activity-desc';if(snapshot)render();};
function renderProjectRows(agents,renderAgent){
  const focusedKey=document.activeElement?.dataset?.statusKey;
  const rows=[];
  for(const group of groupAgents(agents,snapshot.profiles,snapshot.tabs)){
    const header=node('tr',null,'project-heading'),cell=node('td');
    cell.colSpan=7;
    const toggle=node('button',null,'project-toggle');
    toggle.type='button';
    const children=group.agents.map(agent=>renderAgent(agent,group));
    const update=()=>{
      const collapsed=collapsedProjects.has(group.key);
      toggle.setAttribute('aria-expanded',String(!collapsed));
      toggle.textContent=(collapsed?'▸ ':'▾ ')+(group.name||tr('unassignedProject'))+' ('+children.length+')';
      for(const row of children)row.hidden=collapsed;
    };
    toggle.onclick=()=>{
      if(collapsedProjects.has(group.key))collapsedProjects.delete(group.key);
      else collapsedProjects.add(group.key);
      update();
    };
    update();
    cell.append(toggle);header.append(cell);rows.push(header,...children);
  }
  $('rows').replaceChildren(...rows);
  if(focusedKey){
    const toggle=Array.from($('rows').querySelectorAll('.status-toggle')).find(b=>b.dataset.statusKey===focusedKey&&!b.closest('tr').hidden);
    toggle?.focus({preventScroll:true});
  }
}
Object.assign(sk,{DRAFT_RECOVERED:'Rozpracovaný text zmizol – sledovanie obnovené',DRAFT_PRESENT:'Rozpracovaný text – dočasné pozastavenie',DRAFT_OBSERVATION_PENDING:'Čaká na kontrolu rozpracovaného textu',DRAFT_OBSERVATION_CLEARED:'Rozpracovaný text už nie je prítomný. Čaká na obnovenie sledovania podľa existujúcich kontrol.',DRAFT_OBSERVATION_UNVERIFIED:'Prítomnosť rozpracovaného textu sa nepodarilo overiť. Sledovanie stavu pokračuje.',DRAFT_OBSERVATION_ALERT:'Zistené upozornenie alebo dialóg. Skontrolujte konverzáciu; stav textu nie je overený.',UI_ALERT:'Upozornenie alebo potvrdzovací dialóg – vyžaduje kontrolu používateľom; nejde o časový limit.'});
Object.assign(en,{DRAFT_RECOVERED:'Draft cleared – monitoring restored',DRAFT_PRESENT:'Unsent draft – temporary pause',DRAFT_OBSERVATION_PENDING:'Awaiting draft status check',DRAFT_OBSERVATION_CLEARED:'Draft no longer present. Waiting for monitoring recovery under existing checks.',DRAFT_OBSERVATION_UNVERIFIED:'Draft status could not be verified. Status monitoring continues.',DRAFT_OBSERVATION_ALERT:'An alert or dialog was detected. Review the conversation; draft status is unverified.',UI_ALERT:'Alert or confirmation dialog – user review required; not a timeout.'});
Object.assign(sk,{RESPONSE_ARTIFACT_OBSERVED:'Rozpoznaný prvok prílohy na stiahnutie (nie dôkaz dokončenia).',RESPONSE_BODY_UNVERIFIED:'Telo odpovede sa nepodarilo overiť.',RESPONSE_OBSERVATION_UNKNOWN:'Štruktúra odpovede neoverená.',RESPONSE_REVIEW_REQUIRED:'Skontrolujte odpoveď v konverzácii; stav nie je overený.'});
Object.assign(en,{RESPONSE_ARTIFACT_OBSERVED:'Downloadable artifact indicator detected (not proof of completion).',RESPONSE_BODY_UNVERIFIED:'Response body could not be verified.',RESPONSE_OBSERVATION_UNKNOWN:'Response structure unverified.',RESPONSE_REVIEW_REQUIRED:'Review the response in the conversation; its status is unverified.'});
Object.assign(sk,{inactivityMinutes:'Neaktivita (min)',generationMinutes:'Dlhé generovanie (min)',saveDiagnostics:'Uložiť diagnostiku',diagnosticHint:'Iba informačné upozornenia. Hodnota 0 vypína časové upozornenie; neaktivita nikdy nespúšťa pokračovanie.',lastProbeCheck:'Posledná úspešná kontrola karty',TAB_UNAVAILABLE:'Karta nedostupná',TAB_DISCARDED:'Karta uspatá',TAB_LOADING:'Karta sa načítava',PROBE_UNAVAILABLE:'Kontrola karty zlyhala',LONG_GENERATION:'Dlhé generovanie',INACTIVITY:'Neaktivita'});
Object.assign(en,{inactivityMinutes:'Inactivity (min)',generationMinutes:'Long generation (min)',saveDiagnostics:'Save diagnostics',diagnosticHint:'Informational alerts only. Zero disables a time-based alert; inactivity never initiates continuation.',lastProbeCheck:'Last successful tab check',TAB_UNAVAILABLE:'Tab unavailable',TAB_DISCARDED:'Tab discarded',TAB_LOADING:'Tab loading',PROBE_UNAVAILABLE:'Tab check failed',LONG_GENERATION:'Long generation',INACTIVITY:'Inactivity'});
Object.assign(sk,{automationEnabled:'Globálna automatizácia',automationOn:'Zapnutá',automationOff:'Vypnutá',automationHint:'Vypnutie zastaví automatické pridávanie, spúšťanie, opätovné aktivovanie a odosielanie pokynov. Manuálne monitorovanie a nastavenia profilov zostávajú zachované.'});
Object.assign(en,{automationEnabled:'Global automation',automationOn:'Enabled',automationOff:'Disabled',automationHint:'Disabling stops automatic registration, start, reopening and prompt submission. Manual monitoring and profile settings are preserved.'});
Object.assign(sk,{githubLastCheck:'Posledná úspešná kontrola GitHubu',githubLastRequest:'Posledná úspešná požiadavka GitHub',githubBackoff:'GitHub: ďalšia požiadavka najskôr',githubError:'Chyba GitHubu'});
Object.assign(en,{githubLastCheck:'Last successful GitHub check',githubLastRequest:'Last successful GitHub request',githubBackoff:'GitHub: next request no earlier than',githubError:'GitHub error'});
Object.assign(sk,{statusDetails:'Podrobnosti konverzácie a stavu',identityDetails:'Identita konverzácie',identityProfile:'Profil',identityUnknownProfile:'Nepriradený alebo nejednoznačný',identityLocalProfile:'Lokálny / všeobecný – názov profilu nie je evidovaný',identityMode:'Režim pokračovania',diagnosticDetails:'Diagnostika stavu',statusWarning:'Upozornenie – otvorte podrobnosti',statusUnderlying:'Stav pred archiváciou'});
Object.assign(en,{statusDetails:'Conversation and status details',identityDetails:'Conversation identity',identityProfile:'Profile',identityUnknownProfile:'Unassigned or ambiguous',identityLocalProfile:'Local / general – profile name not recorded',identityMode:'Continuation mode',diagnosticDetails:'Status diagnostics',statusWarning:'Warning – open details',statusUnderlying:'Underlying status'});
function statusKey(a){return a.key||a.id;}
function renderStatus(a,display,group){
  const state=node('td',null,'status-cell'),summary=node('div',null,'status-summary');
  const archived=isArchived(a),key=statusKey(a);
  summary.append(node('span',archived?tr('ARCHIVED'):st(a.state),'tag '+(archived?'stop':['READY','GENERATING'].includes(a.state)?'good':['STOPPED','PAUSED'].includes(a.state)?'stop':'wait')));
  const toggle=node('button','i','status-toggle');
  toggle.type='button';
  toggle.dataset.statusKey=key;
  toggle.setAttribute('aria-label',tr('statusDetails')+': '+display.title);
  const details=node('div',null,'status-details');
  details.id='status-details-'+encodeURIComponent(key);
  toggle.setAttribute('aria-controls',details.id);
  const alerts=a.diagnosticAlerts||[],responseLabels=a.responseDiagnosticLabels||[];
  // Keep the existing diagnostic categories; a mere artifact observation is not a warning.
  if(alerts.length||responseLabels.includes('RESPONSE_REVIEW_REQUIRED')||
     ['UI_ALERT','DRAFT_OBSERVATION_ALERT','DRAFT_OBSERVATION_UNVERIFIED'].includes(a.draftObservationLabel)||
     a.reason==='UI_ALERT'){
    const warning=node('span','!','status-warning');
    warning.setAttribute('role','img');
    warning.setAttribute('aria-label',tr('statusWarning'));
    warning.title=tr('statusWarning');
    summary.append(warning);
  }
  summary.append(toggle);
  // The selected general profile ID is not persisted on agents. Do not invent a match.
  const identity=node('div',null,'status-identity');
  identity.append(node('strong',tr('identityDetails'),'detail-heading'));
  const detail=(label,value)=>node('small',tr(label)+': '+(String(value??'').trim()||'—'));
  const project=group.key.startsWith('profile:')?group.name:'';
  identity.append(detail('package',a.config.packageId),detail('name',a.config.name),
    detail('identityProfile',project||tr(localManual(a)?'identityLocalProfile':'identityUnknownProfile')),
    detail('identityMode',tr(localManual(a)?'localManual':a.config.autoContinue?'signalMode':'manualMode')));
  details.append(identity,node('strong',tr('diagnosticDetails'),'detail-heading'));
  const reason=a.draftObservationLabel?tr(a.draftObservationLabel):a.reason?tr(a.reason):'—';
  if(archived){
    details.append(node('small',tr(isAvailabilityArchived(a)?'AUTO_ARCHIVED_UNAVAILABLE':'archivedOn')+': '+time(a.archivedAt)));
    details.append(node('small',tr('statusUnderlying')+': '+st(a.state)));
  }
  details.append(node('small',reason));
  if(isGithubStopped(a))details.append(node('small',snapshot.language==='en'?'Watching for GitHub reopening':'Čaká na opätovné otvorenie na GitHube'));
  if(a.githubState)details.append(node('small','GitHub: '+(a.githubState.status||a.githubState.kind)));
  if(a.config.github.enabled)details.append(node('small',tr('githubLastCheck')+': '+time(a.lastGithubSuccess)));
  details.append(node('small',tr('lastProbeCheck')+': '+time(a.diagnostics?.lastSuccessfulCheck)));
  for(const label of responseLabels)details.append(node('small',tr(label)));
  for(const alert of alerts)details.append(node('span',tr(alert),'tag wait'));
  const update=()=>{
    const expanded=expandedStatuses.has(key);
    toggle.setAttribute('aria-expanded',String(expanded));
    details.hidden=!expanded;
  };
  toggle.onclick=()=>{
    if(expandedStatuses.has(key))expandedStatuses.delete(key);
    else expandedStatuses.add(key);
    update();
  };
  update();
  state.append(summary,details);
  return state;
}
function render(){const existingKeys=new Set(snapshot.agents.map(statusKey));for(const key of expandedStatuses)if(!existingKeys.has(key))expandedStatuses.delete(key);document.documentElement.lang=snapshot.language;document.documentElement.dataset.theme=snapshot.theme;for(const e of document.querySelectorAll('[data-t]'))e.textContent=tr(e.dataset.t);renderSettingsToggle();$('language').value=snapshot.language;$('theme').value=snapshot.theme;$('automationEnabled').checked=snapshot.automationEnabled!==false;$('automationStatus').textContent=tr(snapshot.automationEnabled===false?'automationOff':'automationOn');if(!$('diagnosticForm').contains(document.activeElement)){for(const key of ['inactivityMinutes','generationMinutes'])$(key).value=snapshot.diagnosticSettings?.[key]??0;}if(!$('soundForm').contains(document.activeElement)){for(const [id,key] of [['soundGithub','github'],['soundTab','tab'],['soundMonitoring','monitoring']])$(id).checked=snapshot.soundSettings?.[key]===true;}$('tokenState').textContent=tr(snapshot.hasToken?'stored':'notStored');$('registrationSummary').textContent=tr('registrationSummary')+': '+snapshot.profiles.filter(p=>p.autoRegister===true).map(p=>p.name).join(', ').replace(/^$/,'—');const health=snapshot.githubHealth||{};$('githubHealth').textContent=[tr('githubLastRequest')+': '+time(health.lastSuccessAt),health.backoffUntil>Date.now()?tr('githubBackoff')+': '+time(health.backoffUntil):'',health.lastError?tr('githubError')+': '+health.lastError:''].filter(Boolean).join(' · ');const archived=snapshot.agents.filter(isArchived),as=snapshot.agents.filter(a=>!isArchived(a)),showArchive=$('showArchive').checked===true,visible=showArchive?archived:as;$('archiveCount').textContent=tr('archiveCount')+': '+archived.length;$('bulkAgentActions').hidden=showArchive;$('metrics').replaceChildren(...[['total',as.length],['running',as.filter(a=>a.mode==='running').length],['ready',as.filter(a=>a.state==='READY'||a.state==='REVIEW').length],['paused',as.filter(a=>a.mode==='paused').length]].map(([k,v])=>{const n=node('div',null,'metric');n.append(node('span',tr(k)),node('strong',v));return n;}));$('empty').textContent=tr(showArchive?'archiveEmpty':'empty');$('empty').hidden=!!visible.length;renderProjectRows(queryAgents(visible),(a,group)=>{const r=node('tr'),name=node('td',null,'conversation-name'),display=agentDisplay(a,snapshot.tabs,snapshot.profiles,titleCache);name.append(node('strong',display.title));const state=renderStatus(a,display,group);const controls=node('td'),wrap=node('div',null,'actions');if(isArchived(a)){wrap.append(btn(tr('restore'),()=>call('restore',{id:a.id})),btn(tr('open'),()=>call('open',{id:a.id})));if(isAvailabilityArchived(a)){if(canPauseAvailability(a))wrap.append(btn('Pause',()=>call('action',{id:a.id,action:'pause'})));if(a.mode!=='stopped'||['GH_STOP','ISSUE_CLOSED'].includes(a.reason))wrap.append(btn('Stop',()=>call('action',{id:a.id,action:'stop'})));}}else{for(const action of ['start','pause','resume','stop'])wrap.append(btn(action[0].toUpperCase()+action.slice(1),()=>call('action',{id:a.id,action}),action==='start'?a.mode!=='stopped':action==='resume'?a.mode!=='paused':action==='pause'?a.mode!=='running'&&a.reason!=='DRAFT_PRESENT':a.mode==='stopped'&&!isGithubStopped(a)));wrap.append(btn(tr('open'),()=>call('open',{id:a.id})),btn(tr('edit'),()=>edit(a)),btn(tr('remove'),async()=>{if(confirm(tr('removeQ')))await call('remove',{id:a.id});}));if(canArchive(a))wrap.append(btn(tr('archive'),()=>call('archive',{id:a.id})));if(a.state==='READY'&&!a.config.autoContinue)wrap.append(btn(tr('prepare'),async()=>{const r=await call('prepare',{id:a.id});try{await navigator.clipboard.writeText(r.prompt);notice(tr('copied'));}catch{notice(r.prompt);}await call('open',{id:a.id});}));if(a.mode==='paused'&&['SEND_UNCERTAIN','SEND_UNCERTAIN_RESTART'].includes(a.reason)){wrap.append(btn(tr('confirmSent'),async()=>{if(confirm(tr('sentQ')))await call('action',{id:a.id,action:'acknowledgeSent'});}));}if(a.pending){wrap.append(btn(tr('confirmSent'),async()=>{if(confirm(tr('sentQ')))await call('action',{id:a.id,action:'sent'});}),btn(tr('cancel'),()=>call('action',{id:a.id,action:'cancel'})));}}controls.append(wrap);r.append(name,state,node('td',st(a.mode)),node('td',`${a.cycles}${a.config.maxCycles?' / '+a.config.maxCycles:''}`),node('td',time(a.lastActivity)),node('td',time(a.lastSent)),controls);return r;});renderPendingDiscovery();$('history').replaceChildren(...snapshot.history.map(h=>{const r=node('tr');r.append(node('td',time(h.at)),node('td',[h.agent,h.packageId].filter(Boolean).join(' / ')),node('td',h.event));return r;}));}
async function refresh(afterSave=false){
  if(loading){
    if(!afterSave)return;
    try{await loading;}catch{/* retry with a fresh snapshot after persistence */}
    return refresh(true);
  }
  loading=refreshSnapshot();
  try{await loading;}finally{loading=null;}
}
async function refreshSnapshot(){snapshot=await call('list');
if(!developerModeLoaded){try{developerMode=(await chrome.storage.local.get(DEVELOPER_MODE_KEY))[DEVELOPER_MODE_KEY]===true;}catch{developerMode=false;}developerModeLoaded=true;}
if(!titleCacheLoaded){try{titleCache=(await chrome.storage.local.get(TITLE_CACHE_KEY))[TITLE_CACHE_KEY]||{};}catch{titleCache={};}titleCacheLoaded=true;}
if(!dismissedPrefixesLoaded){try{const stored=(await chrome.storage.local.get(DISMISSED_PREFIXES_KEY))[DISMISSED_PREFIXES_KEY];dismissedPrefixes=Array.isArray(stored)?stored:[];}catch{dismissedPrefixes=[];}dismissedPrefixesLoaded=true;}
const next=updateTitleCache(snapshot.agents,snapshot.tabs,titleCache),changed=JSON.stringify(next)!==JSON.stringify(titleCache);titleCache=next;render();renderModelPreferences(snapshot.language);refreshIntelligence(snapshot);renderPrefixSuggestions();renderRestoredStatistics();renderPortableInventory();renderUpdates();refreshCloudStatus();
if(changed){try{await chrome.storage.local.set({[TITLE_CACHE_KEY]:titleCache});}catch{/* titles remain available in memory */}}}
function edit(a){editing=a?.id||null;const f=$('agentForm'),c=a?.config||config({autoContinue:true});f.reset();$('editorTitle').textContent=tr(a?'edit':'add');$('tabField').hidden=!!a;$('tabField').style.display=a?'none':'';$('tabList').replaceChildren(...snapshot.tabs.filter(t=>!snapshot.agents.some(x=>x.key===chatKey(t.url))).map(t=>{const o=node('option',t.title||t.url);o.value=t.id;return o;}));if(!a&&!$('tabList').options.length){notice(tr('noTabs'));return;}for(const [k,v] of Object.entries(c))if(k!=='github'&&f.elements.namedItem(k)){const el=f.elements.namedItem(k);if(el.type==='checkbox')el.checked=!!v;else el.value=v;}for(const [k,v] of Object.entries(c.github)){const el=f.elements.namedItem(k);if(el){if(el.type==='checkbox')el.checked=v;else el.value=v;}}for(const k of ['ready','wait','stop'])f.elements.namedItem(k).value=c.github.map[k].join(', ');$('formError').textContent='';$('editor').showModal();}
$('agentForm').onsubmit=async e=>{e.preventDefault();const f=e.currentTarget,d=new FormData(f),v=k=>d.get(k)||'',checked=k=>f.elements.namedItem(k).checked;const cfg={autoContinue:checked('autoContinue'),name:v('name'),packageId:v('packageId'),prompt:v('prompt'),interval:v('interval'),delay:v('delay'),maxCycles:v('maxCycles'),github:{enabled:checked('enabled'),repo:v('repo'),branch:v('branch'),issue:v('issue'),path:v('path'),collection:v('collection'),idField:v('idField'),statusField:v('statusField'),dependencyField:v('dependencyField'),autoResume:checked('autoResume'),map:Object.fromEntries(['ready','wait','stop'].map(k=>[k,v(k).split(',')]))}};try{config(cfg);if(cfg.github.enabled&&!await chrome.permissions.contains({origins:['https://api.github.com/*']})){if(!await chrome.permissions.request({origins:['https://api.github.com/*']}))throw Error('GitHub permission denied');}await call(editing?'edit':'add',{id:editing,tabId:Number(v('tabId')),config:cfg});$('editor').close();await refresh();}catch(e){$('formError').textContent=e.message;}};
$('close').onclick=()=>$('editor').close();$('add').onclick=()=>edit(null);$('check').onclick=()=>run(()=>call('check'));for(const b of document.querySelectorAll('[data-all]'))b.onclick=()=>run(()=>call('all',{action:b.dataset.all}));$('diagnosticForm').onsubmit=e=>{e.preventDefault();run(()=>call('settings',{diagnosticSettings:{inactivityMinutes:Number($('inactivityMinutes').value),generationMinutes:Number($('generationMinutes').value)}}));};$('soundForm').onsubmit=e=>{e.preventDefault();run(()=>call('settings',{soundSettings:{github:$('soundGithub').checked,tab:$('soundTab').checked,monitoring:$('soundMonitoring').checked}}));};$('automationEnabled').onchange=e=>run(()=>call('settings',{automationEnabled:e.target.checked}));$('language').onchange=e=>run(()=>call('settings',{language:e.target.value}));$('theme').onchange=e=>run(()=>call('settings',{theme:e.target.value}));$('saveToken').onclick=()=>run(async()=>{await call('settings',{token:$('token').value});$('token').value='';});$('deleteToken').onclick=()=>run(()=>call('settings',{token:''}));$('clear').onclick=()=>run(async()=>{if(confirm(tr('clearQ')))await call('clearHistory');});

Object.assign(sk,{profiles:'Profily konverzácií',profileNew:'Nový projektový profil',profileNewGeneral:'Nový všeobecný profil',profileGeneral:'Všeobecný – bez GitHubu',profileGeneralHint:'Vyberte konverzácie ručne cez Pridať podľa profilu. Po pridaní spustite monitorovanie tlačidlom Start. Pri pripravenosti skontrolujte odpoveď a pripravte pokyn; profil nevyžaduje GitHub ani ID balíka.',profileProjectKind:'Projektový – GitHub',autoAdd:'Pridať podľa profilu',scanningLocal:'Vyhľadávam otvorené konverzácie…',localManual:'Lokálne monitorovanie – manuálna kontrola',BULK_MANUAL_START:'Spustite monitorovanie ručne',REVIEW_REQUIRED:'Vyžaduje manuálnu kontrolu'});
Object.assign(en,{profiles:'Conversation profiles',profileNew:'New project profile',profileNewGeneral:'New general profile',profileGeneral:'General – no GitHub',profileGeneralHint:'Explicitly select conversations via Add by profile. Start monitoring using Start after adding them. When ready, review the reply and prepare the prompt; no GitHub or package ID is required.',profileProjectKind:'Project – GitHub',autoAdd:'Add by profile',scanningLocal:'Scanning open conversations…',localManual:'Local monitoring – manual review',BULK_MANUAL_START:'Start monitoring manually',REVIEW_REQUIRED:'Manual review required'});
const profileLabel=p=>p.name+' · '+tr(isGeneralProfile(p)?'profileGeneral':'profileProjectKind');
const localManual=a=>!a.config.github.enabled&&!a.config.autoContinue&&!a.config.packageId;
function fillProfiles(select){select.replaceChildren(...snapshot.profiles.map(p=>{const o=node('option',profileLabel(p));o.value=p.id;return o;}));}
async function grantGithub(){if(!await chrome.permissions.contains({origins:['https://api.github.com/*']})&&!await chrome.permissions.request({origins:['https://api.github.com/*']}))throw Error('GitHub permission denied');}
let scannedProfile=null,scannedCandidates=new Map();
$('autoAdd').onclick=()=>{fillProfiles($('autoProfile'));$('candidates').replaceChildren();$('scanStatus').textContent=snapshot.profiles.length?'':tr('noProfiles');$('addSelected').disabled=true;scannedProfile=null;scannedCandidates.clear();$('autoDialog').showModal();};
$('autoClose').onclick=()=>$('autoDialog').close();
$('autoProfile').onchange=()=>{scannedProfile=null;scannedCandidates.clear();$('candidates').replaceChildren();$('scanStatus').textContent='';$('addSelected').disabled=true;};
$('scan').onclick=async()=>{const id=$('autoProfile').value,p=snapshot.profiles.find(p=>p.id===id);if(!p)return;const general=isGeneralProfile(p);$('scan').disabled=true;$('addSelected').disabled=true;$('scanStatus').textContent=tr(general?'scanningLocal':'scanning');$('candidates').replaceChildren();try{if(!general)await grantGithub();const results=await call('discover',{profileId:id});if($('autoProfile').value!==id)return;scannedProfile=id;scannedCandidates=new Map(results.map(r=>[r.tabId,{tabId:r.tabId,key:r.key,packageId:r.packageId,config:r.config,scanMapping:r.scanMapping}]));for(const r of results){const label=node('label',null,'inline candidate');const cb=document.createElement('input');cb.type='checkbox';cb.value=r.tabId;cb.disabled=!!r.reason&&r.reason!=='UNKNOWN_STATUS';cb.checked=!general&&!cb.disabled;cb.onchange=updateSelection;label.append(cb,node('div',general?`${r.title} (${tr(r.reason||'eligible')})`:`${r.packageId||'—'} · ${r.role||'—'} · ${r.issue?'#'+r.issue:'—'} · ${r.status||'—'} — ${r.title} (${tr(r.reason||'eligible')})`));$('candidates').append(label);}$('scanStatus').textContent=results.length?`${results.filter(r=>!r.reason||r.reason==='UNKNOWN_STATUS').length} / ${results.length}`:tr('noCandidates');updateSelection();}catch(e){$('scanStatus').textContent=e.message;}finally{$('scan').disabled=false;}};
function selectedTabs(){return [...$('candidates').querySelectorAll('input:checked:not(:disabled)')].map(e=>Number(e.value));}
function updateSelection(){$('addSelected').disabled=!scannedProfile||!selectedTabs().length;}
$('selectAll').onclick=()=>{for(const e of $('candidates').querySelectorAll('input:not(:disabled)'))e.checked=true;updateSelection();};
Object.assign(sk,{BULK_STARTED:'Monitorovanie spustené',BULK_AUTOSTART_OFF:'Automatický štart profilu je vypnutý',BULK_GLOBAL_OFF:'Globálna automatizácia je vypnutá',BULK_STALE_TAB:'Karta alebo identifikátor sa zmenili',bulkStarted:'Spustené',bulkStopped:'Pridané zastavené',bulkSkipped:'Preskočené',bulkOutcomeStarted:'monitorovanie spustené',bulkOutcomeStopped:'zastavené',bulkOutcomeSkipped:'preskočené'});
Object.assign(en,{BULK_STARTED:'Monitoring started',BULK_AUTOSTART_OFF:'Profile auto-start is off',BULK_GLOBAL_OFF:'Global automation is off',BULK_STALE_TAB:'Tab or package identity changed',bulkStarted:'Started',bulkStopped:'Added stopped',bulkSkipped:'Skipped',bulkOutcomeStarted:'monitoring started',bulkOutcomeStopped:'stopped',bulkOutcomeSkipped:'skipped'});
$('addSelected').onclick=async()=>{const tabIds=selectedTabs(),profileId=scannedProfile,selections=tabIds.map(id=>scannedCandidates.get(id)).filter(Boolean);$('addSelected').disabled=true;try{
 const r=await call('bulkAdd',{profileId,tabIds,selections});
 $('autoDialog').close();
 const summary=`${tr('added')}: ${r.count} · ${tr('bulkStarted')}: ${r.started} · ${tr('bulkStopped')}: ${r.stopped} · ${tr('bulkSkipped')}: ${r.skipped}`;
 notice([summary,...r.results.map(x=>`${x.packageId||x.title||'#'+x.tabId}: ${tr('bulkOutcome'+x.outcome[0].toUpperCase()+x.outcome.slice(1))}${x.reason==='BULK_STARTED'?'':' — '+tr(x.reason)}`)].join('\n'));await refresh();
 }catch(e){$('scanStatus').textContent=e.message;updateSelection();}};
Object.assign(sk,{profileName:'Názov profilu',profileProject:'ID projektu (voliteľné)',profilePattern:'Regulárny výraz ID balíka',profileRoleField:'Pole roly',profileIssueField:'Pole čísla issue',profileFormMode:'Formulár',profileJsonMode:'Pokročilé JSON',profileHint:'Upravte profil vo formulári alebo v JSON. Jednotlivo pridané konverzácie sú zastavené. Hromadné pridanie rešpektuje automatický štart profilu.'});
Object.assign(en,{profileName:'Profile name',profileProject:'Project ID (optional)',profilePattern:'Package ID regular expression',profileRoleField:'Role field',profileIssueField:'Issue field',profileFormMode:'Form',profileJsonMode:'Advanced JSON',profileHint:'Edit the profile in the form or JSON. Individually added conversations are stopped. Bulk addition respects profile auto-start.'});
const profileInputs=new Map();
const generalFields=new Set(['name','defaults.prompt','defaults.interval','defaults.delay','defaults.maxCycles']);
for(const [key,label,kind,min] of PROFILE_FIELDS){
  const wrapper=node('label',null,kind==='checkbox'?'inline':kind==='textarea'?'wide':'');
  const caption=node('span',tr(label));caption.dataset.t=label;
  const input=node(kind==='textarea'?'textarea':'input');
  if(kind!=='textarea')input.type=kind==='list'?'text':kind;
  if(kind==='number'){input.min=min;input.step=1;}
  if(kind==='checkbox')wrapper.append(input,caption);else wrapper.append(caption,input);
  profileInputs.set(key,input);$('profileFields').append(wrapper);
}
let profileMode='form';
let editedProfileFields=new Set(),profileJsonBaseline=null,unresolvedDiscoverySchema=false;
function syncRegistrationControls(p){$('profileAutoRegister').checked=p?.autoRegister===true;$('profileAutoStart').checked=p?.autoRegister===true&&p?.autoStart===true;$('profileAutoStart').disabled=!$('profileAutoRegister').checked;}
function registrationValues(p){return isGeneralProfile(p)?{...p,autoRegister:false,autoStart:false}:{...p,autoRegister:$('profileAutoRegister').checked,autoStart:$('profileAutoStart').checked};}
function parseProfileJson(){const raw=JSON.parse($('profileJson').value);if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('Invalid profile JSON');return raw;}
function readProfileDraft(){
  let raw=parseProfileJson();
  if(profileMode==='form'){
    const values=Object.fromEntries([...profileInputs].filter(([key])=>!isGeneralProfile(raw)||generalFields.has(key)).map(([key,input])=>[key,input.type==='checkbox'?input.checked:input.value]));
    raw=editProfileFields(raw,values);
  }
  return registrationValues(raw);
}
function populateProfileForm(p){$('profilePrefix').value=prefixFromPattern(p.pattern);for(const [key,value] of Object.entries(fieldValues(p))){const input=profileInputs.get(key);if(input.type==='checkbox')input.checked=value;else input.value=value;}}
function syncProfileKind(p,mode){
 const general=isGeneralProfile(p);
 $('profileRegistrationControls').hidden=general;
 $('profileGeneralHint').hidden=!general;
 $('profileDiscoveryPanel').hidden=general||mode!=='form';
 $('profilePrefixControls').hidden=general||mode!=='form';
 for(const [key,input] of profileInputs)input.closest('label').hidden=general&&!generalFields.has(key);
}
function setProfileMode(mode,p){resetProfileDiscovery();unresolvedDiscoverySchema=false;editedProfileFields.clear();profileJsonBaseline=mode==='json'?fieldValues(p):null;profileMode=mode;$('profileDiscoveryPanel').hidden=mode!=='form';$('profilePrefixControls').hidden=mode!=='form';$('profileFields').hidden=mode!=='form';$('profileJson').hidden=mode!=='json';$('profileFormMode').disabled=mode==='form';$('profileJsonMode').disabled=mode==='json';$('profileJson').value=JSON.stringify(p,null,2);populateProfileForm(p);syncRegistrationControls(p);syncProfileKind(p,mode);}
$('profileUsePrefix').onclick=()=>{resetProfileDiscovery();try{profileInputs.get('pattern').value=patternForPrefix($('profilePrefix').value);$('profilePrefix').value=prefixFromPattern(profileInputs.get('pattern').value);$('profileError').textContent='';}catch(e){$('profileError').textContent=e.message;}};
profileInputs.get('pattern').oninput=()=>{$('profilePrefix').value=prefixFromPattern(profileInputs.get('pattern').value);};
function switchProfileMode(mode){try{const current=readProfileDraft(),edited=new Set(editedProfileFields),unresolved=unresolvedDiscoverySchema;if(profileJsonBaseline){for(const [key,value] of Object.entries(fieldValues(current)))if(value!==profileJsonBaseline[key])edited.add(key);}setProfileMode(mode,current);editedProfileFields=edited;unresolvedDiscoverySchema=unresolved;$('profileError').textContent='';}catch(e){$('profileError').textContent=e.message;}}
$('profileFormMode').onclick=()=>switchProfileMode('form');
$('profileJsonMode').onclick=()=>switchProfileMode('json');
function showProfile(){const p=snapshot.profiles.find(p=>p.id===$('profileChoice').value)||newProfileDraft(snapshot.tabs,snapshot.profiles);setProfileMode('form',p);$('profileError').textContent='';}
function registrationChanged(){if(!$('profileAutoRegister').checked)$('profileAutoStart').checked=false;$('profileAutoStart').disabled=!$('profileAutoRegister').checked;try{$('profileJson').value=JSON.stringify(registrationValues(parseProfileJson()),null,2);}catch{/* JSON validation on save */}}
$('profileAutoRegister').onchange=registrationChanged;$('profileAutoStart').onchange=registrationChanged;$('profileJson').oninput=()=>{try{const p=parseProfileJson();syncRegistrationControls(p);syncProfileKind(p,profileMode);}catch{}};
$('profiles').onclick=()=>{fillProfiles($('profileChoice'));showProfile();$('profileDialog').showModal();};
$('profileChoice').onchange=showProfile;$('profileClose').onclick=()=>$('profileDialog').close();
$('profileNew').onclick=()=>{$('profileChoice').selectedIndex=-1;setProfileMode('form',newProfileDraft(snapshot.tabs,snapshot.profiles));$('profileError').textContent='';};
$('profileNewGeneral').onclick=()=>{$('profileChoice').selectedIndex=-1;setProfileMode('form',structuredClone(GENERAL_PROFILE_TEMPLATE));$('profileError').textContent='';};
$('profileSave').onclick=async()=>{
  const save=$('profileSave');
  if(save.disabled)return;
  save.disabled=true;
  $('profileError').textContent='';
  try{
    const p=profile(readProfileDraft());
    if(unresolvedDiscoverySchema&&!confirm(tr('profileDiscoveryConfirmManual')))return;
    if(p.autoRegister)await grantGithub();
    await call('profileSave',{profile:p});
  }catch(e){$('profileError').textContent=e.message;return;}
  finally{save.disabled=false;}
  $('profileDialog').close();
  try{await refresh(true);}catch(e){notice(e.message);}
};
$('profileDelete').onclick=async()=>{try{const id=$('profileChoice').value;if(id&&confirm(tr('remove')+'?')){await call('profileRemove',{profileId:id});await refresh();fillProfiles($('profileChoice'));showProfile();}}catch(e){$('profileError').textContent=e.message;}};
Object.assign(sk,{profileDiscoveryHeading:'Automatické vyhľadanie konfigurácie',profileDiscoveryHint:'Výslovne spustite čítanie GitHubu. Výsledok overí skutočné ID balíkov a doplní iba návrh profilu. Nič sa neuloží bez Uložiť.',profileDiscover:'Vyhľadať na GitHube',profileDiscoveryRunning:'Vyhľadávam…',profileDiscoveryCancelled:'Vyhľadávanie zrušené.',profileDiscoveryNeedPrefix:'Najprv nastavte platný vzor ID balíka.',profileDiscoveryNoMatch:'Nenašla sa kompatibilná schéma. Vyberte iný repozitár alebo upravte polia ručne.',profileDiscoveryChooseRepo:'Vyhľadať v inom repozitári',profileDiscoveryChooseSchema:'Vyberte overenú konfiguráciu',profileDiscoveryEvidence:'Overené ID',profileDiscoveryStatuses:'Zistené stavy',profileDiscoveryMissing:'Neoverené – upravte ručne',profileDiscoveryIncomplete:'Výsledky nie sú úplné.',profileDiscoveryErrors:'Nepodarilo sa overiť',profileDiscoveryApplied:'Návrh doplnený. Skontrolujte polia a uložte profil.',profileDiscoveryScope:'Prehľadané repozitáre',profileDiscoveryRoot:'Koreň JSON',profileDiscoveryNoObserved:'Vzor ID bez zhody s otvorenou konverzáciou',profileDiscoveryChoose:'Vyberte pole',profileDiscoveryStale:'Formulár sa zmenil. Spustite vyhľadávanie znovu.',profileDiscoveryUnmapped:'Stavy mimo aktuálneho mapovania – skontrolujte ručne',profileDiscoveryUnverified:'Skontrolujte neoverené alebo ručne upravené polia. Pri uložení sa pre prázdne mapovania použijú existujúce predvolené názvy.',profileDiscoveryPermission:'Prístup ku GitHubu nebol povolený.',profileDiscoveryConfirmManual:'Vyhľadávanie neurčilo jedinú schému. Vyberte overenú konfiguráciu alebo potvrďte uloženie vlastného ručného mapovania. Prázdna kolekcia znamená koreň JSON. Uložiť ručnú konfiguráciu?'});
Object.assign(en,{profileDiscoveryHeading:'Assisted configuration discovery',profileDiscoveryHint:'Explicitly request read-only GitHub discovery. Results verify package IDs and fill a proposed profile only. Nothing is stored until Save.',profileDiscover:'Discover on GitHub',profileDiscoveryRunning:'Discovering…',profileDiscoveryCancelled:'Discovery cancelled.',profileDiscoveryNeedPrefix:'Set a valid package ID pattern first.',profileDiscoveryNoMatch:'No compatible schema found. Choose another repository or edit the fields manually.',profileDiscoveryChooseRepo:'Search another repository',profileDiscoveryChooseSchema:'Choose a verified configuration',profileDiscoveryEvidence:'Verified IDs',profileDiscoveryStatuses:'Observed statuses',profileDiscoveryMissing:'Unverified – edit manually',profileDiscoveryIncomplete:'Results are incomplete.',profileDiscoveryErrors:'Could not verify',profileDiscoveryApplied:'Proposal filled. Review the fields and save the profile.',profileDiscoveryScope:'Repositories searched',profileDiscoveryRoot:'JSON root',profileDiscoveryNoObserved:'Pattern match without an open conversation ID',profileDiscoveryChoose:'Choose field',profileDiscoveryStale:'Form changed. Run discovery again.',profileDiscoveryUnmapped:'Statuses outside the current mapping – review manually',profileDiscoveryUnverified:'Review unverified or manually edited fields. Saving blank mappings uses existing default field names.',profileDiscoveryPermission:'GitHub access was not granted.',profileDiscoveryConfirmManual:'Discovery did not resolve a single schema. Select a verified configuration or explicitly confirm your manual mapping. An empty collection means the JSON root. Save manual configuration?'});
let discoveryGeneration=0,discoveryReady=false;
function resetProfileDiscovery(message=''){
  discoveryGeneration++;discoveryReady=false;
  $('profileDiscover').disabled=false;
  $('profileDiscoveryCancel').disabled=true;
  $('profileDiscoveryResults').replaceChildren();
  $('profileDiscoveryStatus').textContent=message;
}
$('profileDiscoveryCancel').onclick=()=>resetProfileDiscovery(tr('profileDiscoveryCancelled'));
$('profileDialog').addEventListener('close',()=>resetProfileDiscovery());
$('profileDialog').addEventListener('input',e=>{
  if(e.target.closest('#profileDiscoveryPanel'))return;
  const field=[...profileInputs].find(([,input])=>input===e.target)?.[0];
  if(field)editedProfileFields.add(field);
  if(!discoveryReady){resetProfileDiscovery();return;}
  if(['pattern','project','github.repo','github.branch','github.path','github.collection','github.idField','github.statusField'].includes(field)){
    resetProfileDiscovery(tr('profileDiscoveryStale'));return;
  }
  // Evidence remains attached to the discovered schema. A manual optional
  // field edit supersedes its inline choice without touching other fields.
  if(field){
    const select=$('profileDiscoveryResults').querySelector('[data-profile-mapping="'+field+'"]');
    if(select)select.value='__choose__';
  }
});
function mappingSelect(label,fields,field){
  const wrapper=node('label'),select=node('select');
  select.setAttribute('aria-label',tr(label));select.dataset.profileMapping=field;
  wrapper.append(node('span',tr(label)),select);
  const placeholder=node('option',tr('profileDiscoveryChoose'));placeholder.value='__choose__';select.append(placeholder);
  for(const f of fields){const option=node('option',f);option.value=f;select.append(option);}
  return {wrapper,select};
}
function renderDiscovery(result,generation,repoOverride=''){
  const output=$('profileDiscoveryResults');
  output.replaceChildren();
  output.append(node('p',tr('profileDiscoveryScope')+': '+(result.scanned.join(', ')||'—'),'hint'));
  if(result.incomplete)output.append(node('p',tr('profileDiscoveryIncomplete'),'hint'));
  if(result.errors.length){
    const details=node('details');details.append(node('summary',tr('profileDiscoveryErrors')+': '+result.errors.length));
    for(const e of result.errors)details.append(node('p',[e.repo,e.path,e.message].filter(Boolean).join(' · ')));
    output.append(details);
  }
  if(result.repositories.length){
    const wrapper=node('label'),select=node('select'),none=node('option','—');none.value='';select.append(none);
    for(const r of result.repositories){const o=node('option',r.repo+' · '+r.branch);o.value=r.repo;select.append(o);}
    select.setAttribute('aria-label',tr('profileDiscoveryChooseRepo'));
    wrapper.append(node('span',tr('profileDiscoveryChooseRepo')),select);
    const search=node('button',tr('profileDiscover'));search.disabled=true;
    select.onchange=()=>{search.disabled=!select.value;};
    search.onclick=()=>startProfileDiscovery(select.value);
    output.append(wrapper,search);
  }
  if(!result.candidates.length){output.append(node('p',tr('profileDiscoveryNoMatch')));return;}
  const needsSelection=result.candidates.length!==1||result.incomplete;
  unresolvedDiscoverySchema=needsSelection;
  if(needsSelection)output.append(node('p',tr('profileDiscoveryChooseSchema')));
  const choice=node('select'),empty=node('option','—');choice.setAttribute('aria-label',tr('profileDiscoveryChooseSchema'));empty.value='';choice.append(empty);
  result.candidates.forEach((c,i)=>{
    const option=node('option',[c.repo,c.branch,c.path,c.collection||tr('profileDiscoveryRoot'),c.idField,c.statusField].join(' · '));
    option.value=String(i);choice.append(option);
  });
  const detail=node('div');choice.hidden=!needsSelection;output.append(choice,detail);
  const show=(explicit=false)=>{
    if(choice.value==='')return;
    if(generation!==discoveryGeneration||!$('profileDialog').open)return;
    const c=result.candidates[Number(choice.value)];
    // Preserve the live draft, including edits made after a prior selection.
    const current=readProfileDraft(),choices=discoveryMappings(c);
    const next=proposedProfile(current,c,choices);
    const optional=[['dependency','github.dependencyField','dependencyField',c.dependencyFields],['role','roleField','profileRoleField',c.roleFields],['issue','issueField','profileIssueField',c.issueFields]];
    // Explicit repository/schema selection may replace its identity; never
    // silently replace manually edited optional fields or unrelated settings.
    const identity=explicit||repoOverride?[]:['github.repo','github.branch','github.path'];
    const preserved=[];
    for(const field of [...identity,'github.collection','github.idField','github.statusField',...optional.map(([,field])=>field)]){
      if(editedProfileFields.has(field)){
        const candidateValue=field.startsWith('github.')?next.github[field.slice(7)]:next[field];
        const manualValue=field.startsWith('github.')?current.github[field.slice(7)]:current[field];
        if(manualValue!==candidateValue)preserved.push(field);
        if(field.startsWith('github.'))next.github[field.slice(7)]=manualValue;else next[field]=manualValue;
      }
    }
    $('profileJson').value=JSON.stringify(next,null,2);populateProfileForm(next);syncRegistrationControls(next);
    unresolvedDiscoverySchema=false;discoveryReady=true;detail.replaceChildren();
    detail.append(node('p',[c.repo,c.branch,c.path,c.collection||tr('profileDiscoveryRoot'),c.idField,c.statusField].join(' · '),'hint'));
    detail.append(node('p',tr(c.observedMatches?'profileDiscoveryEvidence':'profileDiscoveryNoObserved')+': '+c.matchedIds.join(', ')));
    detail.append(node('p',tr('profileDiscoveryStatuses')+': '+c.statuses.join(', ')));
    const mapped=Object.values(current.github.map||{}).flat().map(x=>String(x).trim().toUpperCase());
    const unmapped=c.statuses.filter(x=>!mapped.includes(x));
    if(unmapped.length)detail.append(node('p',tr('profileDiscoveryUnmapped')+': '+unmapped.join(', '),'hint'));
    const fields=node('div',null,'fields');
    for(const [kind,field,label,options] of optional){
      if(choices[kind]&&!editedProfileFields.has(field))continue;
      if(options.length>1&&!choices[kind]){
        const {wrapper,select}=mappingSelect(label,options,field);
        select.onchange=()=>{
          if(generation!==discoveryGeneration||!discoveryReady||select.value==='__choose__')return;
          profileInputs.get(field).value=select.value;
          editedProfileFields.add(field);
        };
        fields.append(wrapper);
      }else if(!choices[kind]||editedProfileFields.has(field)){
        fields.append(node('p',tr(label)+': '+tr('profileDiscoveryMissing'),'hint'));
      }
    }
    if(fields.childNodes.length)detail.append(fields);
    if(preserved.length)detail.append(node('p',tr('profileDiscoveryUnverified'),'hint'));
    $('profileDiscoveryStatus').textContent=tr('profileDiscoveryApplied')+
      (preserved.length||optional.some(([kind])=>!choices[kind])?' '+tr('profileDiscoveryUnverified'):'');
  };
  choice.onchange=()=>{try{show(true);}catch(e){$('profileDiscoveryStatus').textContent=e.message;}};
  if(result.candidates.length===1&&!result.incomplete){choice.value='0';show();}
  else if(result.candidates.length>1&&!result.incomplete){
    const current=readProfileDraft(),next=structuredClone(current);
    const common=key=>result.candidates.every(c=>c[key]===result.candidates[0][key]);
    for(const key of ['repo','branch','path','collection','idField','statusField']){
      if(!editedProfileFields.has('github.'+key))next.github[key]=common(key)?result.candidates[0][key]:'';
    }
    const maps=result.candidates.map(discoveryMappings);
    for(const [kind,field] of [['dependency','github.dependencyField'],['role','roleField'],['issue','issueField']]){
      if(!editedProfileFields.has(field)){
        const value=maps.every(m=>m[kind]===maps[0][kind])?maps[0][kind]:'';
        if(field.startsWith('github.'))next.github[field.slice(7)]=value;else next[field]=value;
      }
    }
    if(!next.name&&common('repo'))next.name=result.candidates[0].name||result.candidates[0].repo.split('/').at(-1);
    $('profileJson').value=JSON.stringify(next,null,2);populateProfileForm(next);syncRegistrationControls(next);
    discoveryReady=true;
    $('profileDiscoveryStatus').textContent=tr('profileDiscoveryChooseSchema')+'. '+tr('profileDiscoveryUnverified');
  }

}
async function startProfileDiscovery(repoOverride=''){
  resetProfileDiscovery();
  const generation=discoveryGeneration;
  const active=()=>generation===discoveryGeneration&&$('profileDialog').open&&profileMode==='form';
  let draft;
  try{
    draft=readProfileDraft();
    if(!draft.pattern)throw Error(tr('profileDiscoveryNeedPrefix'));
    new RegExp(draft.pattern,'i');
    const ids=observedPackageIds(snapshot.tabs,draft),hint=projectNameHint(snapshot.tabs,draft),prefix=prefixFromPattern(draft.pattern);
    const searchDraft=structuredClone(draft);
    if(repoOverride){searchDraft.github.repo=repoOverride;searchDraft.github.branch='';searchDraft.github.path='';}
    $('profileDiscover').disabled=true;$('profileDiscoveryCancel').disabled=false;
    $('profileDiscoveryStatus').textContent=tr('profileDiscoveryRunning');
    await grantGithub();
    if(!active())return;
    const result=await searchProfile({draft:searchDraft,ids,hint:hint||draft.name,prefix,active,
      request:m=>call('profileDiscovery',m),progress:p=>{if(active())$('profileDiscoveryStatus').textContent=tr('profileDiscoveryRunning')+' '+p.repo+' · '+p.index+'/'+p.total+' · '+p.path;}});
    if(!active())return;
    if(JSON.stringify(readProfileDraft())!==JSON.stringify(draft)){resetProfileDiscovery(tr('profileDiscoveryStale'));return;}
    $('profileDiscoveryStatus').textContent='';
    renderDiscovery(result,generation,repoOverride);
  }catch(e){if(active())$('profileDiscoveryStatus').textContent=/permission denied/i.test(e.message)?tr('profileDiscoveryPermission'):e.message;}
  finally{if(active()){$('profileDiscover').disabled=false;$('profileDiscoveryCancel').disabled=true;}}
}
$('profileDiscover').onclick=()=>startProfileDiscovery();


Object.assign(sk,{configuration:'Prenos konfigurácie',configurationHint:'Export obsahuje projektové profily, jazyk a tému. Neobsahuje token, relácie ani sledované konverzácie a históriu.',configurationExport:'Exportovať JSON',configurationImport:'Importovať JSON',configurationFile:'Konfiguračný súbor',configurationMerge:'Profily sa zlúčia podľa ID. Existujúce profily, ktoré nie sú v súbore, zostanú zachované. Import môže zmeniť nastavenia automatickej registrácie; skontrolujte náhľad.',configurationApply:'Použiť import',configurationAdded:'Nové profily',configurationUpdated:'Zmenené profily',configurationUnchanged:'Nezmenené profily',configurationPreferences:'Jazyk a téma',configurationDone:'Konfigurácia importovaná'});
Object.assign(en,{configuration:'Configuration portability',configurationHint:'Export includes conversation profiles, language and theme. It excludes the token, sessions, tracked conversations and history.',configurationExport:'Export JSON',configurationImport:'Import JSON',configurationFile:'Configuration file',configurationMerge:'Profiles merge by ID. Existing profiles absent from the file are retained. Import may change automatic registration settings; review the preview.',configurationApply:'Apply import',configurationAdded:'New profiles',configurationUpdated:'Changed profiles',configurationUnchanged:'Unchanged profiles',configurationPreferences:'Language and theme',configurationDone:'Configuration imported'});
Object.assign(sk,{encryptedBackupExport:'Šifrovaný backup',backupExportHint:'Heslo si bezpečne uschovajte. Bez neho zálohu nie je možné obnoviť. Minimálne 8 znakov.',backupPassword:'Heslo zálohy',backupConfirmPassword:'Zopakujte heslo',backupIncludeToken:'Zahrnúť aj môj uložený GitHub token',backupRestoreToken:'Obnoviť aj GitHub token zo zálohy',backupDownload:'Stiahnuť šifrovaný backup',backupDecrypt:'Dešifrovať a zobraziť náhľad',backupPasswordMismatch:'Heslá sa nezhodujú.',backupCredentialExcluded:'Token nie je súčasťou zálohy.',backupCredentialAdd:'Záloha obsahuje token. Obnova ho môže pridať.',backupCredentialReplace:'Záloha obsahuje odlišný token. Obnova ho môže nahradiť.',backupCredentialUnchanged:'Záloha obsahuje rovnaký token.'});
Object.assign(en,{encryptedBackupExport:'Encrypted backup',backupExportHint:'Keep your password safe. The backup cannot be restored without it. Minimum 8 characters.',backupPassword:'Backup password',backupConfirmPassword:'Repeat password',backupIncludeToken:'Include my stored GitHub token',backupRestoreToken:'Also restore the GitHub token from this backup',backupDownload:'Download encrypted backup',backupDecrypt:'Decrypt and preview',backupPasswordMismatch:'Passwords do not match.',backupCredentialExcluded:'The backup does not include a token.',backupCredentialAdd:'The backup contains a token that can be added.',backupCredentialReplace:'The backup contains a different token that can replace the existing one.',backupCredentialUnchanged:'The backup contains the same token.'});
let pendingConfiguration=null,configurationRead=0,encryptedEnvelope=null;
function downloadConfiguration(data,name){
  const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)+'\n'],{type:'application/json'}));
  const link=document.createElement('a');link.href=url;link.download=name;
  document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function cancelBackupPreview(id){if(id)call('encryptedBackupCancel',{previewId:id}).catch(()=>{});}
function resetConfiguration(){
  configurationRead++;
  cancelBackupPreview(pendingConfiguration?.id);
  pendingConfiguration=null;encryptedEnvelope=null;
  $('configurationApply').disabled=true;$('configurationPreview').textContent='';$('configurationError').textContent='';
  $('backupUnlock').hidden=true;$('backupImportPassword').value='';$('backupRestoreTokenRow').hidden=true;$('backupRestoreToken').checked=false;
}
function renderConfigurationPreview(result){
  const c=result.changes,groups=[['configurationAdded',c.added],['configurationUpdated',c.updated],['configurationUnchanged',c.unchanged]];
  const detail=groups.map(([k,ps])=>tr(k)+': '+ps.length+'\n'+ps.map(p=>p.name+' ('+p.id+')'+(p.before?'\n'+tr('configurationBefore')+': '+JSON.stringify(p.before,null,2):'')+(p.after?'\n'+tr('configurationAfter')+': '+JSON.stringify(p.after,null,2):'')).join('\n\n')).join('\n\n')+'\n\n'+tr('configurationPreferences')+': '+c.preferences.before.language+' / '+c.preferences.before.theme+' → '+c.preferences.after.language+' / '+c.preferences.after.theme;
  const labels={excluded:'backupCredentialExcluded',add:'backupCredentialAdd',replace:'backupCredentialReplace',unchanged:'backupCredentialUnchanged'};
  $('configurationPreview').textContent=detail+(c.credential?'\n\n'+tr(labels[c.credential]):'');
  $('backupRestoreTokenRow').hidden=!['add','replace'].includes(c.credential);
  $('backupRestoreToken').checked=false;
  pendingConfiguration=result;$('configurationApply').disabled=false;
}
$('configurationExport').onclick=()=>run(async()=>downloadConfiguration(await call('configurationExport'),'agentmason-configuration.json'));
function clearExportPassword(){$('backupExportPassword').value='';$('backupConfirmPassword').value='';$('backupIncludeToken').checked=false;}
$('encryptedBackupExport').onclick=()=>{clearExportPassword();$('backupIncludeToken').disabled=!snapshot?.hasToken;$('backupExportError').textContent='';$('backupExportDialog').showModal();};
$('backupExportClose').onclick=()=>$('backupExportDialog').close();
$('backupExportDialog').addEventListener('close',clearExportPassword);
$('backupExportForm').onsubmit=async e=>{
  e.preventDefault();const password=$('backupExportPassword').value;
  if(password!==$('backupConfirmPassword').value){$('backupExportError').textContent=tr('backupPasswordMismatch');return;}
  $('backupExportSubmit').disabled=true;$('backupExportClose').disabled=true;
  try{const data=await call('encryptedBackupExport',{password,includeToken:$('backupIncludeToken').checked});downloadConfiguration(data,'agentmason-encrypted-backup.json');$('backupExportDialog').close();}
  catch(e){$('backupExportError').textContent=e.message;}
  finally{$('backupExportSubmit').disabled=false;$('backupExportClose').disabled=false;clearExportPassword();}
};
$('configurationImport').onclick=()=>{resetConfiguration();$('configurationFile').value='';$('configurationDialog').showModal();};
$('configurationClose').onclick=()=>$('configurationDialog').close();
$('configurationDialog').addEventListener('close',resetConfiguration);
$('configurationFile').onchange=async()=>{
  resetConfiguration();const read=configurationRead,file=$('configurationFile').files[0];if(!file)return;
  try{
    const configuration=JSON.parse(await file.text());
    if(read!==configurationRead||!$('configurationDialog').open)return;
    if(isEncryptedBackup(configuration)){encryptedEnvelope=configuration;$('backupUnlock').hidden=false;return;}
    const result=await call('configurationPreview',{configuration});
    if(read!==configurationRead||!$('configurationDialog').open)return;
    renderConfigurationPreview(result);
  }catch(e){if(read===configurationRead)$('configurationError').textContent=e.message;}
};
$('backupDecrypt').onclick=async()=>{
  if(!encryptedEnvelope)return;
  const read=++configurationRead,password=$('backupImportPassword').value,envelope=encryptedEnvelope;
  $('backupImportPassword').value='';$('backupDecrypt').disabled=true;$('configurationError').textContent='';$('configurationApply').disabled=true;
  cancelBackupPreview(pendingConfiguration?.id);pendingConfiguration=null;
  try{
    const result=await call('encryptedBackupPreview',{envelope,password});
    if(read!==configurationRead||!$('configurationDialog').open){cancelBackupPreview(result.id);return;}
    $('backupUnlock').hidden=true;renderConfigurationPreview(result);
  }catch(e){if(read===configurationRead)$('configurationError').textContent=e.message;}
  finally{$('backupDecrypt').disabled=false;}
};
$('configurationApply').onclick=async()=>{
  const p=pendingConfiguration;if(!p)return;$('configurationApply').disabled=true;$('configurationFile').disabled=true;$('configurationClose').disabled=true;
  try{
    if(p.id)await call('encryptedBackupImport',{previewId:p.id,restoreToken:$('backupRestoreToken').checked});
    else await call('configurationImport',{configuration:p.configuration,revision:p.revision});
    pendingConfiguration=null;$('configurationDialog').close();await refresh();notice(tr('configurationDone'));
  }catch(e){cancelBackupPreview(p.id);pendingConfiguration=null;$('configurationError').textContent=e.message;$('configurationFile').value='';}
  finally{$('configurationFile').disabled=false;$('configurationClose').disabled=false;}
};

Object.assign(sk,{
  versionHeading:'Aktualizácie',versionCheck:'Skontrolovať verziu',versionHint:'Ručná kontrola verejných vydaní a schválených testovacích zostáv na GitHube. Bez tokenu a aktualizácií na pozadí.',
  versionLink:'Otvoriť vydania na GitHube',versionStable:'Stabilné vydanie',versionTest:'Schválená testovacia zostava',versionApproval:'Záznam schválenia',versionUpdate:'Aktualizovať – stiahnuť zdrojový ZIP',
  versionInstalled:'Nainštalovaná verzia',versionUnknownCommit:'Presný commit neznámy',versionDeclaredCommit:'Deklarovaný commit',versionIdle:'Zatiaľ neskontrolované',versionChecking:'Kontrolujem…',
  versionAvailable:'Dostupná novšia stabilná verzia',versionCurrent:'Nie je dostupná novšia stabilná verzia',versionNoRelease:'Verejné stabilné vydanie nenájdené',
  versionNoApproved:'Žiadna schválená testovacia zostava',versionCatalogMissing:'Zoznam schválených zostáv nie je dostupný',versionSameBuild:'Zhodný deklarovaný testovací commit',
  versionDifferentBuild:'Dostupný iný schválený testovací commit (nie nutne novší)',versionUnknownBuild:'Schválená testovacia zostava je dostupná; nainštalovaný commit nepoznáme',
  versionFailed:'Kontrola zlyhala',versionRecheck:'Znova overujem vybranú zostavu…',versionChanged:'Ponuka sa zmenila. Skontrolujte nový výsledok a vyberte znova.',
  versionDownloadRequested:'Stiahnutie vyžiadané v Chrome. Dokončenie alebo chybu overte v Stiahnutých súboroch. Aktualizácia ešte nie je nainštalovaná.',
  versionDownloadFailed:'Stiahnutie sa nepodarilo spustiť',versionExtensions:'Otvoriť správu rozšírení',
  versionInstallHint:'Rozbalená inštalácia: zálohujte pôvodný priečinok a konfiguráciu, rozbaľte schválený ZIP mimo neho, aktualizujte súbory v pôvodnom priečinku so zachovaním identity a lokálnej OAuth konfigurácie. Potom v správe rozšírení kliknite na Znova načítať a overte verziu, ID a dáta. Rozšírenie neodinštalujte. Priama inštalácia vyžaduje nastavený používateľský host vo Windows; stiahnutie ani načítanie nie je dôkazom úspešnej inštalácie. Inštalácie z Chrome Web Store aktualizuje Chrome samostatne.',
  versionOpenFailed:'Nepodarilo sa otvoriť správu rozšírení'
});
Object.assign(en,{
  versionHeading:'Updates',versionCheck:'Check version',versionHint:'Manual check of public releases and approved test builds on GitHub. No token or background updating.',
  versionLink:'Open GitHub releases',versionStable:'Stable release',versionTest:'Approved test build',versionApproval:'Approval record',versionUpdate:'Update – download source ZIP',
  versionInstalled:'Installed version',versionUnknownCommit:'Exact commit unknown',versionDeclaredCommit:'Declared commit',versionIdle:'Not checked yet',versionChecking:'Checking…',
  versionAvailable:'Newer stable version available',versionCurrent:'No newer stable version available',versionNoRelease:'No public stable release found',
  versionNoApproved:'No approved test build',versionCatalogMissing:'Approved build catalog unavailable',versionSameBuild:'Matching declared test commit',
  versionDifferentBuild:'Different approved test commit available (not necessarily newer)',versionUnknownBuild:'Approved test build available; installed commit unknown',
  versionFailed:'Check failed',versionRecheck:'Rechecking selected build…',versionChanged:'Offer changed. Review the new result and select again.',
  versionDownloadRequested:'Download requested in Chrome. Check Downloads for completion or failure. Update is not installed.',
  versionDownloadFailed:'Could not initiate download',versionExtensions:'Open extensions manager',
  versionInstallHint:'Unpacked installation: back up the original folder and configuration, extract the approved ZIP elsewhere, update files in the original folder while retaining identity and local OAuth configuration. Then click Reload in the extensions manager and verify version, ID and data. Do not uninstall. Direct installation requires a configured Windows user host; download or reload alone does not establish successful installation. Chrome Web Store installations are updated separately by Chrome.',
  versionOpenFailed:'Could not open extensions manager'
});
Object.assign(sk,{versionNativeHeading:'Priama aktualizácia vo Windows',versionNativeInstall:'Aktualizovať',versionNativeStatus:'Overiť lokálny aktualizátor',versionNativeRollback:'Vrátiť predchádzajúce súbory',versionNativeReload:'Znova načítať rozšírenie',versionNativeHint:'Vyžaduje jednorazovú používateľskú registráciu hosta (pozri README). Pred výmenou súborov ukončite prebiehajúcu prácu. Chrome môže požiadať o voliteľné oprávnenie. Ak host nie je dostupný, použite ZIP. Po načítaní znovu otvorte dashboard a overte hosta a dáta.',versionNativeChecking:'Overujem lokálny stav…',versionNativeInstalling:'Host overuje a inštaluje súbory…',versionNativeRolling:'Host obnovuje zálohu…',versionNativeReady:'Host dostupný; deklarovaná verzia na disku a v Chrome sa zhodujú. Overte aj svoje dáta.',versionNativeVersionOnly:'Host dostupný; číselné verzie sa zhodujú, presný commit nepoznáme.',versionNativeMismatch:'Súbory na disku a bežiaca verzia sa nezhodujú. Načítajte rozšírenie až po overení zálohy a výsledku.',versionNativeRecovery:'Nedokončená transakcia. Nepokračujte v inštalácii ani načítaní; pozri postup obnovy v README.',versionNativeFiles:'Súbory nainštalované podľa hosta. Načítanie a funkčnosť ešte neoverené.',versionNativeRolled:'Súbory obnovené podľa hosta. Načítanie a dáta ešte neoverené.',versionNativeError:'Host nedostupný alebo výsledok neoverený. Overte lokálny stav pred opakovaním alebo načítaním.',versionNativeReloadFailed:'Načítanie sa nepodarilo vyžiadať',versionNativeBackup:'Záloha',versionNativeStage:'Pripravené súbory',versionNativeDisplaced:'Odložené súbory',versionNativeRollbackQ:'Obnoviť predchádzajúce súbory? Návrat zdrojov nemusí vrátiť zmeny schémy lokálnych dát.'});
Object.assign(en,{versionNativeHeading:'Direct Windows update',versionNativeInstall:'Update',versionNativeStatus:'Check local updater',versionNativeRollback:'Restore previous files',versionNativeReload:'Reload extension',versionNativeHint:'Requires one-time user-level host registration (see README). Finish ongoing work before replacing files. Chrome may request optional permission. Use ZIP if the host is unavailable. After reload, reopen the dashboard and check the host and your data.',versionNativeChecking:'Checking local state…',versionNativeInstalling:'Host is verifying and installing files…',versionNativeRolling:'Host is restoring the backup…',versionNativeReady:'Host available; declared on-disk and Chrome builds match. Verify your data as well.',versionNativeVersionOnly:'Host available; numeric versions match, exact commit unknown.',versionNativeMismatch:'On-disk and running builds differ. Reload only after reviewing the backup and result.',versionNativeRecovery:'Incomplete transaction. Do not install or reload; see recovery instructions in README.',versionNativeFiles:'Files installed according to host. Reload and functionality not verified yet.',versionNativeRolled:'Files restored according to host. Reload and data not verified yet.',versionNativeError:'Host unavailable or outcome unverified. Check local state before retrying or reloading.',versionNativeReloadFailed:'Could not request reload',versionNativeBackup:'Backup',versionNativeStage:'Staged files',versionNativeDisplaced:'Displaced files',versionNativeRollbackQ:'Restore the previous source files? Source rollback may not undo local data schema changes.'});
const updateState={stable:null,test:null,busy:false,feedback:null,native:null,nativeFeedback:null,nativeUncertain:false};
const updateLabels={available:'versionAvailable',current:'versionCurrent',noRelease:'versionNoRelease',noApproved:'versionNoApproved',catalogMissing:'versionCatalogMissing',sameBuild:'versionSameBuild',differentBuild:'versionDifferentBuild',unknownBuild:'versionUnknownBuild',error:'versionFailed',checking:'versionChecking'};
function currentBuild(){try{return installedBuild(chrome.runtime.getManifest?.());}catch{return {version:null,commit:null};}}
function nativeMutationBlocked(installed){const n=updateState.native;return updateState.nativeUncertain||!!n&&(n.status!=='ready'||!buildMatches(installed,n));}
function renderUpdates(){
  const installed=currentBuild();
  $('versionInstalled').textContent=tr('versionInstalled')+': '+(installed.version||'—')+' · '+(installed.commit?tr('versionDeclaredCommit')+': '+installed.commit:tr('versionUnknownCommit'));
  $('versionCheck').disabled=updateState.busy;
  for(const [kind,statusId,buttonId,linkId] of [['stable','versionStatus','versionUpdate','versionLink'],['test','versionTestStatus','versionTestUpdate','versionApproval']]){
    const result=updateState[kind],link=$(linkId),button=$(buttonId);
    $(statusId).textContent=result?tr(updateLabels[result.status])+(result.latest?' · '+result.latest:'')+(result.commit?' · '+result.commit:'')+(result.error?': '+result.error:''):tr('versionIdle');
    button.hidden=!downloadCandidate(kind,result);button.disabled=updateState.busy;
    const nativeButton=$(buttonId+'Native');
    nativeButton.hidden=button.hidden||!nativeAvailable(chrome.runtime.getManifest?.());
    nativeButton.disabled=updateState.busy||nativeMutationBlocked(installed);
    const url=kind==='stable'?result?.url:result?.approval;
    link.hidden=!url;
    if(url)link.href=url;else link.removeAttribute('href');
  }
  const native=updateState.native,feedback=updateState.nativeFeedback;
  $('versionNativePanel').hidden=!nativeAvailable(chrome.runtime.getManifest?.());
  $('versionNativeStatus').disabled=updateState.busy;
  const matching=native?.status==='ready'&&buildMatches(installed,native);
  $('versionNativeRollback').hidden=!matching||native.canRollback!==true;
  $('versionNativeRollback').disabled=updateState.busy;
  $('versionNativeReload').hidden=!(native?.status==='ready'&&!matching||['filesInstalled','filesRolledBack'].includes(native?.status));
  $('versionNativeReload').disabled=updateState.busy;
  $('versionNativeResult').textContent=feedback?tr(feedback.key)+(feedback.error?': '+feedback.error:''):'';
  $('versionNativeDetails').textContent=native?[native.version,native.commit,...[['backup','versionNativeBackup'],['stage','versionNativeStage'],['displaced','versionNativeDisplaced']].filter(([k])=>native[k]).map(([k,label])=>tr(label)+': '+native[k])].filter(Boolean).join(' · '):'';
  $('versionFeedback').textContent=updateState.feedback?tr(updateState.feedback.key)+(updateState.feedback.error?': '+updateState.feedback.error:''):'';
}
async function readUpdate(kind){
  try{
    const installed=currentBuild();
    if(!installed.version)throw Error('Installed version unavailable');
    return await (kind==='stable'?checkRelease(installed.version):checkTestBuild(installed));
  }catch(e){return {status:'error',error:e.message};}
}
$('versionCheck').onclick=async()=>{
  if(updateState.busy)return;
  updateState.busy=true;updateState.feedback=null;updateState.stable=updateState.test={status:'checking'};renderUpdates();
  try{
    await grantGithub();
    [updateState.stable,updateState.test]=await Promise.all([readUpdate('stable'),readUpdate('test')]);
  }catch(e){updateState.stable=updateState.test={status:'error',error:e.message};}
  finally{updateState.busy=false;renderUpdates();}
};
async function requestUpdate(kind){
  if(updateState.busy)return;
  const offered=downloadCandidate(kind,updateState[kind]);
  if(!offered)return;
  updateState.busy=true;updateState.feedback={key:'versionRecheck'};renderUpdates();
  try{
    await grantGithub();
    const latest=await readUpdate(kind);updateState[kind]=latest;
    const verified=downloadCandidate(kind,latest);
    if(latest.status==='error')throw Error(latest.error);
    if(!verified||offered.identity!==verified.identity){updateState.feedback={key:'versionChanged'};return;}
    await chrome.tabs.create({url:verified.url});
    updateState.feedback={key:'versionDownloadRequested'};
  }catch(e){updateState.feedback={key:'versionDownloadFailed',error:e.message};}
  finally{updateState.busy=false;renderUpdates();}
}
async function runNative(action,kind){
  if(updateState.busy)return;
  const current=currentBuild(), prior=updateState.native;
  let offer=null;
  if(action==='install'){
    const result=updateState[kind];
    if(!downloadCandidate(kind,result)||nativeMutationBlocked(current))return;
    offer=kind==='test'?{kind,version:result.latest,commit:result.commit,approval:result.approval}:{kind,version:result.latest.replace(/^v/,''),tag:result.latest};
  }
  if(action==='rollback'&&(!prior?.canRollback||!buildMatches(current,prior)||!confirm(tr('versionNativeRollbackQ'))))return;
  updateState.busy=true;updateState.native=null;
  updateState.nativeFeedback={key:action==='status'?'versionNativeChecking':action==='install'?'versionNativeInstalling':'versionNativeRolling'};renderUpdates();
  try{
    // The host independently revalidates the selected offer and package. Do not
    // request GitHub permission or make a second permission prompt before this call.
    const result=await nativeRequest(chrome,action,current,offer);
    updateState.native=result;updateState.nativeUncertain=false;
    if(action==='status')updateState.nativeFeedback={key:result.status==='recoveryRequired'?'versionNativeRecovery':buildMatches(current,result)?(current.commit?'versionNativeReady':'versionNativeVersionOnly'):'versionNativeMismatch'};
    else{
      updateState.nativeFeedback={key:action==='install'?'versionNativeFiles':'versionNativeRolled'};
      updateState.stable=updateState.test=null;
    }
  }catch(e){updateState.nativeUncertain=true;updateState.nativeFeedback={key:'versionNativeError',error:e.message};}
  finally{updateState.busy=false;renderUpdates();}
}
$('versionNativeStatus').onclick=()=>runNative('status');
$('versionUpdateNative').onclick=()=>runNative('install','stable');
$('versionTestUpdateNative').onclick=()=>runNative('install','test');
$('versionNativeRollback').onclick=()=>runNative('rollback');
$('versionNativeReload').onclick=()=>{
  if(updateState.busy||$('versionNativeReload').hidden)return;
  try{chrome.runtime.reload();}
  catch(e){updateState.nativeFeedback={key:'versionNativeReloadFailed',error:e.message};renderUpdates();}
};
$('versionUpdate').onclick=()=>requestUpdate('stable');
$('versionTestUpdate').onclick=()=>requestUpdate('test');
$('versionExtensions').onclick=async()=>{
  try{await chrome.tabs.create({url:'chrome://extensions/'});}
  catch(e){updateState.feedback={key:'versionOpenFailed',error:e.message};renderUpdates();}
};

Object.assign(sk,{configurationBefore:'Pred importom',configurationAfter:'Po importe'});
Object.assign(en,{configurationBefore:'Before import',configurationAfter:'After import'});

Object.assign(sk,{prefixSuggestions:'Návrhy nových projektových profilov',prefixSuggestionsHint:'Z otvorených konverzácií boli lokálne rozpoznané neznáme prefixy. Ide iba o návrhy; nič sa nepridá ani nespustí automaticky.',profilePrefix:'Prefix balíka (napr. EX)',profileUsePrefix:'Použiť prefix',profilePrefixHint:'Použitím prefixu vytvoríte regulárny výraz pre číselné ID balíkov. Existujúci výraz sa nemení, kým prefix výslovne nepoužijete.',prefixSetup:'Nastaviť profil',prefixDismiss:'Skryť návrh',prefixConversations:'Rozpoznané konverzácie',prefixReset:'Obnoviť skryté návrhy'});
Object.assign(en,{prefixSuggestions:'Suggested new project profiles',prefixSuggestionsHint:'Unknown prefixes were detected locally in open conversations. These are suggestions only; nothing is added or started automatically.',profilePrefix:'Package prefix (e.g. EX)',profileUsePrefix:'Use prefix',profilePrefixHint:'Applying a prefix generates a regular expression for numeric package IDs. The existing expression is unchanged unless you explicitly apply a prefix.',prefixSetup:'Set up profile',prefixDismiss:'Dismiss suggestion',prefixConversations:'Detected conversations',prefixReset:'Restore dismissed suggestions'});
function renderPrefixSuggestions(){
  const list=$('prefixSuggestionsList'),suggestions=unknownPrefixSuggestions(snapshot.tabs,snapshot.profiles,dismissedPrefixes);
  list.replaceChildren();$('prefixSuggestionsPanel').hidden=!suggestions.length&&!dismissedPrefixes.length;
  prefixSuggestionCount=suggestions.length;renderDeveloperMode();
  for(const item of suggestions){
    const row=node('div',null,'actions candidate');
    row.append(node('strong',item.prefix),node('span',tr('prefixConversations')+': '+item.count),btn(tr('prefixSetup'),()=>{
      fillProfiles($('profileChoice'));$('profileChoice').selectedIndex=-1;
      setProfileMode('form',suggestedProfile(item));$('profileError').textContent='';$('profileDialog').showModal();
    }),btn(tr('prefixDismiss'),async()=>{
      dismissedPrefixes=[...new Set([...dismissedPrefixes,item.prefix])];
      await chrome.storage.local.set({[DISMISSED_PREFIXES_KEY]:dismissedPrefixes});renderPrefixSuggestions();
    }));
    list.append(row);
  }
  if(dismissedPrefixes.length)list.append(btn(tr('prefixReset'),async()=>{
    dismissedPrefixes=[];await chrome.storage.local.set({[DISMISSED_PREFIXES_KEY]:[]});renderPrefixSuggestions();
  }));
}

Object.assign(sk,{restoredStatistics:'Importované štatistiky',restoredStatisticsHint:'Historické údaje zo zálohy. Neovplyvňujú aktívne počítadlá ani monitorovanie.'});
Object.assign(en,{restoredStatistics:'Imported statistics',restoredStatisticsHint:'Historical values from a backup. They do not affect active counters or monitoring.'});
Object.assign(sk,{portableInventory:'Synchronizovaný inventár',portableInventoryHint:'Prenosné záznamy sa môžu líšiť od miestneho monitorovania. Neaktivujú ani nemenia existujúcich agentov.',portableInventoryStatus:'Miestny stav',portableInventoryLocal:'Miestny záznam existuje',portableInventoryOnly:'Iba v inventári'});
Object.assign(en,{portableInventory:'Synchronized inventory',portableInventoryHint:'Portable records may differ from local monitoring. They do not activate or modify existing agents.',portableInventoryStatus:'Local status',portableInventoryLocal:'Local record exists',portableInventoryOnly:'Inventory only'});
function renderPortableInventory(){
  const rows=Array.isArray(snapshot.portableInventory)?snapshot.portableInventory:[];
  $('portableInventoryPanel').hidden=rows.length===0;
  $('portableInventoryRows').replaceChildren(...rows.map(item=>{
    const row=node('tr'),agent=snapshot.agents.find(a=>a.key===item.key);
    row.append(node('td',[item.config.name,item.config.packageId].filter(Boolean).join(' / ')),node('td',item.url),node('td',tr(agent?'portableInventoryLocal':'portableInventoryOnly')));
    return row;
  }));
}
function renderRestoredStatistics(){
  const rows=Array.isArray(snapshot.restoredStatistics)?snapshot.restoredStatistics:[];
  $('restoredStatisticsPanel').hidden=rows.length===0;
  $('restoredStatisticsRows').replaceChildren(...rows.map(item=>{
    const row=node('tr'),agent=snapshot.agents.find(a=>a.key===item.key);
    const identity=node('td',null,'conversation-name');
    identity.append(node('strong',agent?.config?.name||item.key),node('small',agent?.config?.name?item.key:''));
    row.append(identity,node('td',item.cycles),node('td',time(item.lastSent)));
    return row;
  }));
}

Object.assign(sk,{cloudHeading:'Google Drive',cloudHint:'Voliteľné šifrované zálohy v úložisku aplikácie. Manuálny export a obnova sú nezávislé od automatickej synchronizácie.',cloudUnavailable:'OAuth klient v tejto zostave ešte nie je nakonfigurovaný.',cloudDisconnected:'Google Drive nie je pripojený.',cloudCandidate:'Potvrďte účet:',cloudConnected:'Pripojený účet:',cloudConnect:'Pripojiť Google Drive',cloudConfirm:'Potvrdiť tento účet',cloudDisconnect:'Odpojiť',cloudExport:'Uložiť šifrovanú zálohu do Drive',cloudRestore:'Obnoviť zálohu z Drive',cloudPasswordHint:'Heslo zálohy si bezpečne uschovajte. Minimálne 8 znakov.',cloudToken:'GitHub token',cloudInventory:'Zoznam konverzácií',cloudHistory:'História udalostí',cloudStatistics:'Štatistiky',cloudList:'Načítať zálohy',cloudBackup:'Záloha',cloudExportDone:'Šifrovaná záloha uložená',cloudRestoreDone:'Záloha obnovená',cloudChooseBackup:'Vyberte zálohu.',cloudNoBackup:'Žiadne zálohy.',cloudOptionalAvailable:'Dostupné voliteľné údaje',cloudOptionalChanges:'Vybrané voliteľné údaje',cloudRestoreHint:'Zmena výberu vyžaduje nový náhľad. Skontrolujte údaje pred použitím.',cloudTokenReplace:'Nahradiť uložený token',cloudTokenAdd:'Pridať token',cloudTokenRemove:'Odstrániť uložený token',cloudTokenUnchanged:'Token bez zmeny',cloudTokenExcluded:'Token nezahrnutý',cloudMissingPermission:'Prístup k Drive nebol povolený.',cancel:'Zrušiť'});
Object.assign(en,{cloudHeading:'Google Drive',cloudHint:'Optional encrypted backups in application storage. Manual export and restore are independent of automatic synchronization.',cloudUnavailable:'The OAuth client is not configured in this build.',cloudDisconnected:'Google Drive is not connected.',cloudCandidate:'Confirm account:',cloudConnected:'Connected account:',cloudConnect:'Connect Google Drive',cloudConfirm:'Confirm this account',cloudDisconnect:'Disconnect',cloudExport:'Save encrypted backup to Drive',cloudRestore:'Restore backup from Drive',cloudPasswordHint:'Keep your backup password safe. Minimum eight characters.',cloudToken:'GitHub token',cloudInventory:'Conversation inventory',cloudHistory:'Event history',cloudStatistics:'Statistics',cloudList:'List backups',cloudBackup:'Backup',cloudExportDone:'Encrypted backup saved',cloudRestoreDone:'Backup restored',cloudChooseBackup:'Select a backup.',cloudNoBackup:'No backups.',cloudOptionalAvailable:'Available optional data',cloudOptionalChanges:'Selected optional data',cloudRestoreHint:'Changing the selection requires a new preview. Review before applying.',cloudTokenReplace:'Replace stored token',cloudTokenAdd:'Add token',cloudTokenRemove:'Remove stored token',cloudTokenUnchanged:'Token unchanged',cloudTokenExcluded:'Token excluded',cloudMissingPermission:'Drive access was not granted.',cancel:'Cancel'});
const cloudCategoryIds={githubToken:'Token',inventory:'Inventory',history:'History',statistics:'Statistics'};
const cloudCategoryLabels={githubToken:'cloudToken',inventory:'cloudInventory',history:'cloudHistory',statistics:'cloudStatistics'};
Object.assign(sk,{cloudRememberHeading:'Heslo zálohy na tomto zariadení',cloudRememberPassword:'Zapamätať heslo na tomto zariadení',cloudRememberHint:'Heslo sa po úspešnej operácii uloží lokálne v profile Chrome bez ochrany systémovým trezorom. Pri kompromitácii profilu môže byť čitateľné. Do záloh ani na Drive sa neukladá. Po reštarte znova potvrďte účet; synchronizácia sa nezapne sama.',cloudForgetPassword:'Zabudnúť heslo',cloudRemembered:'Heslo je uložené. Prázdne pole použije uložené heslo.',cloudRememberNext:'Heslo sa uloží po úspešnej operácii.',cloudNotRemembered:'Heslo nie je uložené.',cloudForgot:'Heslo odstránené; automatická synchronizácia vypnutá.',cloudExportProgress:'Šifrujem a ukladám zálohu…',cloudListProgress:'Načítavam zálohy…',cloudListDone:'Zálohy načítané. Vyberte zálohu.',cloudPreviewProgress:'Sťahujem a dešifrujem zálohu…',cloudPreviewReady:'Náhľad je pripravený. Skontrolujte údaje a potvrďte obnovu.',cloudPreviewCancelled:'Náhľad zrušený. Vytvorte nový náhľad.',cloudApplyProgress:'Obnovujem potvrdenú zálohu…',cloudBadPassword:'Nesprávne heslo alebo poškodená záloha. Skontrolujte heslo a skúste znova.',cloudNetworkError:'Pripojenie k Drive zlyhalo. Skontrolujte sieť a skúste znova.',cloudReconnectError:'Pripojenie k účtu Drive nie je platné. Pripojte a potvrďte účet znova.',cloudPreviewExpired:'Náhľad už nie je platný. Vytvorte nový náhľad.',cloudInvalidBackup:'Neplatná alebo nepodporovaná záloha. Vyberte inú zálohu.',cloudOperationError:'Operácia zlyhala. Skontrolujte pripojenie a nastavenia a skúste znova.'});
Object.assign(en,{cloudRememberHeading:'Backup password on this device',cloudRememberPassword:'Remember password on this device',cloudRememberHint:'After a successful operation the password is saved locally in the Chrome profile, without OS credential vault protection. A compromised profile may expose it. It is not included in backups or sent to Drive. Confirm the account again after browser restart; synchronization is not enabled automatically.',cloudForgetPassword:'Forget password',cloudRemembered:'Password saved. Leave the field blank to use it.',cloudRememberNext:'Password will be saved after a successful operation.',cloudNotRemembered:'Password is not saved.',cloudForgot:'Password removed; automatic synchronization disabled.',cloudExportProgress:'Encrypting and saving backup…',cloudListProgress:'Loading backups…',cloudListDone:'Backups loaded. Select a backup.',cloudPreviewProgress:'Downloading and decrypting backup…',cloudPreviewReady:'Preview ready. Review the data and confirm restore.',cloudPreviewCancelled:'Preview cancelled. Create a new preview.',cloudApplyProgress:'Restoring confirmed backup…',cloudBadPassword:'Incorrect password or damaged backup. Check the password and try again.',cloudNetworkError:'Drive connection failed. Check your network and try again.',cloudReconnectError:'Drive account connection is no longer valid. Reconnect and confirm the account.',cloudPreviewExpired:'Preview is no longer valid. Create a new preview.',cloudInvalidBackup:'Invalid or unsupported backup. Select another backup.',cloudOperationError:'Operation failed. Check the connection and settings and try again.'});
Object.assign(sk,{cloudCredentialWarning:'Operácia bola úspešná, ale nové heslo sa nepodarilo uložiť. Pred ďalšou operáciou skontrolujte stav hesla.',cloudCredentialUnavailable:'Lokálne úložisko hesla nie je dostupné. Zadajte heslo ručne.',cloudForgetFailed:'Heslo sa nepodarilo úplne odstrániť. Skúste zabudnutie zopakovať.'});
Object.assign(en,{cloudCredentialWarning:'Operation succeeded, but the new password could not be saved. Check the password status before the next operation.',cloudCredentialUnavailable:'Local password storage is unavailable. Enter the password manually.',cloudForgetFailed:'Password removal did not fully succeed. Try forgetting it again.'});
Object.assign(sk,{cloudPasswordSavedOffline:'Heslo je uložené na tomto zariadení. Môžete ho zabudnúť aj bez pripojenia k Drive.',cloudDisconnectCleanup:'Odpojenie nebolo úplne dokončené. Zopakujte odpojenie.',cloudConfirmStorageFailed:'Účet sa nepodarilo potvrdiť pre chybu lokálneho úložiska. Skúste pripojenie znova.',cloudCleanupPersistenceUnavailable:'Stav odpojenia sa nepodarilo spoľahlivo uložiť. Zopakujte odpojenie; ak úložisko nefunguje, úplne ukončite prehliadač.'});
Object.assign(en,{cloudPasswordSavedOffline:'A password is saved on this device. You can forget it without connecting to Drive.',cloudDisconnectCleanup:'Disconnect cleanup did not fully complete. Retry disconnect.',cloudConfirmStorageFailed:'Account confirmation failed due to local storage. Reconnect and try again.',cloudCleanupPersistenceUnavailable:'Disconnect state could not be reliably saved. Retry disconnect; if storage remains unavailable, fully quit the browser.'});
let cloudState={configured:false,account:null,candidate:null},cloudBusy=false,cloudPending=null,cloudGeneration=0,cloudStatusGeneration=0;
let rememberOptIn=false,rememberFeedback=null,cloudApplying=false;
const cloudFeedback={};
function feedback(id,key){cloudFeedback[id]=key;$(id).textContent=key?tr(key):'';}
function cloudErrorKey(error){
  const message=String(error?.message||'');
  if(message===tr('cloudMissingPermission'))return 'cloudMissingPermission';
  if(/Drive disconnect cleanup could not be persisted/i.test(message))return 'cloudCleanupPersistenceUnavailable';
  if(/Drive (disconnect|session) cleanup failed/i.test(message))return 'cloudDisconnectCleanup';
  if(/Drive account confirmation storage failed/i.test(message))return 'cloudConfirmStorageFailed';
  if(/Local password removal failed/i.test(message))return 'cloudForgetFailed';
  if(/Incorrect password/i.test(message))return 'cloudBadPassword';
  if(/Password must contain|Password required/i.test(message))return 'cloudPasswordHint';
  if(/preview cancelled/i.test(message))return 'cloudPreviewCancelled';
  if(/preview expired|preview again|Configuration changed/i.test(message))return 'cloudPreviewExpired';
  if(/authorization expired|account changed|confirm a Drive account|confirm a drive|reconnect|HTTP (401|403)/i.test(message))return 'cloudReconnectError';
  if(/network|fetch|HTTP [45][0-9][0-9]/i.test(message))return 'cloudNetworkError';
  if(/invalid .*backup|unsupported .*backup|not found/i.test(message))return 'cloudInvalidBackup';
  return 'cloudOperationError';
}
function cloudSelection(prefix){return Object.fromEntries(Object.entries(cloudCategoryIds).map(([k,v])=>[k,$(prefix+v).checked]));}
function clearCloudPreview(){cloudGeneration++;cloudPending=null;$('cloudPreviewText').textContent='';$('cloudApply').disabled=true;}
function clearCloudPasswords(){for(const id of ['cloudExportPassword','cloudExportConfirm','cloudRestorePassword','cloudSyncPassword'])$(id).value='';}
function renderCloudState(){
  const {configured,account,candidate}=cloudState;
  $('cloudStatus').textContent=!configured?tr('cloudUnavailable'):account?tr('cloudConnected')+' '+account.email:candidate?tr('cloudCandidate')+' '+candidate.email:tr('cloudDisconnected');
  if(cloudState.cleanupRequired)$('cloudStatus').textContent+=' '+tr(cloudState.cleanupPersistenceUnavailable?'cloudCleanupPersistenceUnavailable':'cloudDisconnectCleanup');
  $('cloudConnect').disabled=!configured||cloudBusy||!!account||!!candidate;
  $('cloudConfirm').hidden=!candidate;$('cloudConfirm').disabled=cloudBusy;
  $('cloudDisconnect').hidden=!account&&!candidate&&!cloudState.cleanupRequired;$('cloudDisconnect').disabled=cloudBusy;
  $('cloudControls').hidden=!account;
  $('cloudRememberPassword').checked=rememberOptIn;
  $('cloudRememberPassword').disabled=cloudBusy||!account;
  $('cloudForgetPassword').disabled=cloudBusy||(!cloudState.localPasswordSaved&&!cloudState.remembered&&!rememberOptIn&&!cloudState.automatic?.enabled&&!cloudState.credentialUnavailable&&rememberFeedback!=='cloudForgetFailed');
  $('cloudRememberStatus').textContent=tr(rememberFeedback||(cloudState.credentialUnavailable?'cloudCredentialUnavailable':cloudState.remembered?'cloudRemembered':cloudState.localPasswordSaved?'cloudPasswordSavedOffline':rememberOptIn?'cloudRememberNext':'cloudNotRemembered'));
  for(const id of ['cloudExport','cloudList','cloudPreview'])$(id).disabled=cloudBusy;
  renderSyncControls();
  $('cloudApply').disabled=cloudBusy||!cloudPending;
  $('cloudCancel').disabled=!account||cloudApplying;
  $('cloudBackupChoice').disabled=cloudApplying;
  for(const suffix of Object.values(cloudCategoryIds))$('cloudRestore'+suffix).disabled=cloudApplying;
  for(const [id,key] of Object.entries(cloudFeedback))$(id).textContent=key?tr(key):'';
}
async function refreshCloudStatus(){
  if(cloudBusy)return;
  const generation=++cloudStatusGeneration;
  try{
    const next=await call('cloudStatus');
    if(cloudBusy||generation!==cloudStatusGeneration)return;
    if(next?.configured!==undefined){
      if(cloudState.account?.id!==next.account?.id){
        clearSyncReview();clearCloudPreview();clearCloudPasswords();$('cloudBackupChoice').replaceChildren();
        rememberOptIn=next.remembered===true;rememberFeedback=null;
        if(!next.account&&cloudState.account&&!cloudFeedback.cloudError)feedback('cloudError','cloudReconnectError');
        feedback('cloudRestoreFeedback',null);
      }else if(next.remembered===true)rememberOptIn=true;
      else if(cloudState.remembered===true)rememberOptIn=false;
      cloudState=next;renderCloudState();
    }
  }catch{/* Offline local configuration remains available. */}
}
async function cloudRun(fn,feedbackId='cloudError',progress=null){
  if(cloudBusy)return;
  cloudStatusGeneration++;cloudBusy=true;feedback('cloudError',null);
  if(progress)feedback(feedbackId,progress);
  renderCloudState();
  try{await fn();}catch(e){feedback(feedbackId,cloudErrorKey(e));}
  finally{cloudBusy=false;renderCloudState();await refreshCloudStatus();}
}
function passwordOptions(password){return {password,remember:rememberOptIn,accountId:cloudState.account?.id};}
async function forgetCloudPassword(){
  clearCloudPreview();clearSyncReview();clearCloudPasswords();
  try{await call('cloudForgetPassword');}catch(e){rememberFeedback='cloudForgetFailed';throw e;}
  cloudState={...cloudState,remembered:false,localPasswordSaved:false,automatic:{enabled:false,status:'disabled'}};
  rememberOptIn=false;rememberFeedback='cloudForgot';
  feedback('cloudRestoreFeedback',null);
}
$('cloudRememberPassword').onchange=()=>{
  rememberFeedback=null;
  if(!$('cloudRememberPassword').checked){
    rememberOptIn=false;
    if(cloudState.remembered||cloudState.automatic?.enabled)return cloudRun(forgetCloudPassword);
    clearCloudPasswords();
  }else rememberOptIn=true;
  renderCloudState();
};
$('cloudForgetPassword').onclick=()=>cloudRun(forgetCloudPassword);
$('cloudConnect').onclick=()=>cloudRun(async()=>{
  if(!await chrome.permissions.contains({origins:[DRIVE_ORIGIN]})&&!await chrome.permissions.request({origins:[DRIVE_ORIGIN]}))throw Error(tr('cloudMissingPermission'));
  const candidate=await call('cloudBegin');
  cloudState={configured:true,account:null,candidate};clearCloudPreview();
});
$('cloudConfirm').onclick=()=>cloudRun(async()=>{
  const account=await call('cloudConfirm',{accountId:cloudState.candidate?.id});
  cloudState={configured:true,account,candidate:null};clearSyncReview();clearCloudPreview();clearCloudPasswords();$('cloudBackupChoice').replaceChildren();
  rememberOptIn=false;rememberFeedback=null;
});
$('cloudDisconnect').onclick=()=>cloudRun(async()=>{
  await call('cloudDisconnect');clearSyncReview();cloudState={...cloudState,account:null,candidate:null,remembered:false,localPasswordSaved:false,cleanupRequired:false};clearCloudPreview();
  $('cloudBackupChoice').replaceChildren();clearCloudPasswords();rememberOptIn=false;rememberFeedback=null;
});
$('cloudExport').onclick=()=>cloudRun(async()=>{
  const password=$('cloudExportPassword').value,confirmPassword=$('cloudExportConfirm').value;
  $('cloudExportPassword').value='';$('cloudExportConfirm').value='';
  if(password!==confirmPassword){feedback('cloudExportFeedback','backupPasswordMismatch');return;}
  const result=await call('cloudExport',{...passwordOptions(password),selection:cloudSelection('cloudExport')});
  rememberFeedback=result?.credentialWarning?'cloudCredentialWarning':null;feedback('cloudExportFeedback','cloudExportDone');
},'cloudExportFeedback','cloudExportProgress');
function cancelCloudPreview(showFeedback=true){
  clearCloudPreview();if(showFeedback)feedback('cloudRestoreFeedback','cloudPreviewCancelled');
  call('cloudCancel').catch(()=>{});
}
$('cloudList').onclick=()=>cloudRun(async()=>{
  cancelCloudPreview(false);const files=await call('cloudList');const select=$('cloudBackupChoice');
  select.replaceChildren(...files.map(file=>{const option=node('option',file.name||file.createdTime||file.id);option.value=file.id;return option;}));
  feedback('cloudRestoreFeedback',files.length?'cloudListDone':'cloudNoBackup');
},'cloudRestoreFeedback','cloudListProgress');
function cloudPreviewText(result){
  const c=result.changes.configuration||result.changes;
  const groups=[['configurationAdded',c.added],['configurationUpdated',c.updated],['configurationUnchanged',c.unchanged]];
  const lines=groups.flatMap(([label,items])=>[tr(label)+': '+items.length,...items.map(p=>p.name+' ('+p.id+')'+(p.before?'\n'+tr('configurationBefore')+': '+JSON.stringify(p.before,null,2):'')+(p.after?'\n'+tr('configurationAfter')+': '+JSON.stringify(p.after,null,2):''))]);
  lines.push(tr('configurationPreferences')+': '+c.preferences.before.language+' / '+c.preferences.before.theme+' → '+c.preferences.after.language+' / '+c.preferences.after.theme);
  if(result.available){lines.push('',tr('cloudOptionalAvailable'));for(const [k,v] of Object.entries(result.available.optional))if(v!==null)lines.push(tr(cloudCategoryLabels[k])+': '+(k==='githubToken'?'✓':v));}
  const optional=result.changes.optional||{};
  lines.push('',tr('cloudOptionalChanges'));
  const credential=optional.githubToken||result.changes.credential;
  if(credential)lines.push(tr('cloudToken'+credential[0].toUpperCase()+credential.slice(1)));
  for(const k of ['inventory','history','statistics'])if(optional[k])lines.push(tr(cloudCategoryLabels[k])+': '+JSON.stringify(optional[k],null,2));
  lines.push('',tr('cloudRestoreHint'));
  return lines.join('\n');
}
$('cloudPreview').onclick=()=>cloudRun(async()=>{
  const backupId=$('cloudBackupChoice').value,password=$('cloudRestorePassword').value;
  $('cloudRestorePassword').value='';clearCloudPreview();const generation=cloudGeneration;
  if(!backupId){feedback('cloudRestoreFeedback','cloudChooseBackup');return;}
  const selection=cloudSelection('cloudRestore');
  try{
    const result=await call('cloudPreview',{backupId,...passwordOptions(password),selection});
    if(generation!==cloudGeneration){await call('cloudCancel');return;}
    const preview=cloudPreviewText(result);
    cloudPending={previewId:result.previewId,restoreToken:selection.githubToken};
    $('cloudPreviewText').textContent=preview;
    rememberFeedback=result.credentialWarning?'cloudCredentialWarning':null;feedback('cloudRestoreFeedback','cloudPreviewReady');
  }catch(error){
    if(generation===cloudGeneration){clearCloudPreview();await call('cloudCancel').catch(()=>{});throw error;}
  }
},'cloudRestoreFeedback','cloudPreviewProgress');
$('cloudApply').onclick=()=>cloudRun(async()=>{
  if(!cloudPending)return;
  const pending=cloudPending;clearCloudPreview();cloudApplying=true;renderCloudState();
  try{await call('cloudApply',pending);
    feedback('cloudRestoreFeedback','cloudRestoreDone');await refresh();
  }finally{cloudApplying=false;}
},'cloudRestoreFeedback','cloudApplyProgress');
$('cloudCancel').onclick=()=>cancelCloudPreview();
$('cloudBackupChoice').onchange=()=>cancelCloudPreview();
for(const suffix of Object.values(cloudCategoryIds))$('cloudRestore'+suffix).onchange=()=>cancelCloudPreview();

Object.assign(sk,{cloudSyncHeading:'Synchronizácia konfigurácie',cloudSyncHint:'Manuálna synchronizácia môže zmeniť miestne aj cloudové nastavenia. Voliteľné kategórie vyberte samostatne. Automatickú synchronizáciu zapnite pre túto reláciu prehliadača. Po reštarte prehliadača alebo rozšírenia ju znova odomknite.',cloudSyncRun:'Synchronizovať teraz',cloudSyncResolve:'Použiť vybrané rozhodnutia',cloudSyncLocal:'Použiť miestne',cloudSyncRemote:'Použiť cloudové',cloudSyncSelect:'Vyberte rozhodnutie',cloudSyncInitial:'Prvé pripojenie – rozdielne konfigurácie',cloudSyncMissing:'Cloudová kategória chýba. Skontrolujte výber a začnite nový pokus.',cloudSyncDone:'Synchronizácia dokončená',cloudSyncConflict:'Vyriešte konflikty',cloudSyncFork:'Súbežné cloudové revízie zostali zachované. Spustite synchronizáciu znova a skontrolujte prípadné konflikty.',cloudSyncRetry:'Údaje sa zmenili. Spustite nový náhľad.',cloudSyncFailed:'Synchronizácia sa nedokončila',cloudSyncRevision:'Cloudová revízia',cloudSyncLocalValue:'Miestne údaje',cloudSyncRemoteValue:'Cloudové údaje'});
Object.assign(en,{cloudSyncHeading:'Configuration synchronization',cloudSyncHint:'Manual synchronization can change local and cloud settings. Select optional categories separately. Enable automatic synchronization for this browser session. Unlock it again after restarting the browser or extension.',cloudSyncRun:'Synchronize now',cloudSyncResolve:'Apply selected decisions',cloudSyncLocal:'Use local',cloudSyncRemote:'Use cloud',cloudSyncSelect:'Select a decision',cloudSyncInitial:'First connection – differing configurations',cloudSyncMissing:'Cloud category is missing. Review selection and start again.',cloudSyncDone:'Synchronization completed',cloudSyncConflict:'Resolve conflicts',cloudSyncFork:'Concurrent cloud revisions were preserved. Synchronize again and review any conflicts.',cloudSyncRetry:'Data changed. Start a new review.',cloudSyncFailed:'Synchronization did not complete',cloudSyncRevision:'Cloud revision',cloudSyncLocalValue:'Local data',cloudSyncRemoteValue:'Cloud data'});
let syncReview=null,syncChoices={},syncGeneration=0;
function clearSyncReview(){
  syncGeneration++;syncReview=null;syncChoices={};
  $('cloudSyncReview').replaceChildren();$('cloudSyncStatus').textContent='';$('cloudSyncPassword').value='';
  $('cloudSyncResolve').disabled=true;
}
Object.assign(sk,{cloudSyncEnable:'Zapnúť automatickú synchronizáciu',cloudSyncDisable:'Vypnúť automatickú synchronizáciu',cloudAutoEnabled:'Automatická synchronizácia je odomknutá pre túto reláciu.',cloudAutoDisabled:'Automatická synchronizácia je vypnutá.',cloudAutoRunning:'Synchronizujem konfiguráciu…',cloudAutoPaused:'Automatická synchronizácia sa zastavila. Skontrolujte stav a spustite nový náhľad.'});
Object.assign(en,{cloudSyncEnable:'Enable automatic synchronization',cloudSyncDisable:'Disable automatic synchronization',cloudAutoEnabled:'Automatic synchronization is unlocked for this session.',cloudAutoDisabled:'Automatic synchronization is off.',cloudAutoRunning:'Synchronizing configuration…',cloudAutoPaused:'Automatic synchronization stopped. Review the status and start a new review.'});
function renderSyncControls(){
  const automatic=cloudState.automatic||{enabled:false,running:false,status:'disabled'};
  const enabled=automatic.enabled===true;
  $('cloudAutoSyncStatus').textContent=automatic.running?tr('cloudAutoRunning'):enabled?tr('cloudAutoEnabled'):
    automatic.status==='disabled'?tr('cloudAutoDisabled'):tr('cloudAutoPaused')+' ('+automatic.status+')';
  $('cloudSyncEnable').disabled=cloudBusy||!cloudState.account||enabled||automatic.running;
  $('cloudSyncDisable').disabled=!enabled;
  $('cloudSyncRun').disabled=cloudBusy||!cloudState.account||automatic.running;
  $('cloudSyncResolve').disabled=cloudBusy||!cloudState.account||!collectSyncChoices(syncReview,syncChoices);
  $('cloudSyncCancel').disabled=cloudBusy||!cloudState.account;
  $('cloudSyncPassword').disabled=cloudBusy||enabled;
  for(const [key,suffix] of Object.entries(cloudCategoryIds)){
    const input=$('cloudSync'+suffix);
    input.disabled=cloudBusy||enabled;
    if(enabled&&automatic.selection)input.checked=automatic.selection[key]===true;
  }
  for(const select of $('cloudSyncReview').querySelectorAll('select'))select.disabled=cloudBusy;
}
function showSyncReview(result){
  syncReview=result;syncChoices={};
  const rows=syncReviewFields(result).map(field=>{
    const row=node('div',null,'panel');
    row.append(node('strong',field.key==='initial'?tr('cloudSyncInitial'):field.key));
    for(const [label,value] of (field.options?field.options.map(o=>[tr('cloudSyncRevision')+' '+o.head,o.value]):[[tr('cloudSyncLocalValue'),field.local],[tr('cloudSyncRemoteValue'),field.remote]])){
      const pre=node('pre',label+': '+JSON.stringify(value??null,null,2));
      pre.style.whiteSpace='pre-wrap';pre.style.overflowWrap='anywhere';row.append(pre);
    }
    if(field.blocked){row.append(node('p',tr('cloudSyncMissing'),'hint'));return row;}
    const select=node('select');
    select.setAttribute('aria-label',field.key);
    for(const [value,label] of [['',tr('cloudSyncSelect')],...(field.options?field.options.map(o=>[o.head,tr('cloudSyncRevision')+' '+o.head]):[['local',tr('cloudSyncLocal')],['remote',tr('cloudSyncRemote')]])]){
      const option=node('option',label);option.value=value;select.append(option);
    }
    select.onchange=()=>{Object.defineProperty(syncChoices,field.key,{value:select.value,writable:true,configurable:true,enumerable:true});renderSyncControls();};
    row.append(select);return row;
  });
  $('cloudSyncReview').replaceChildren(...rows);
  $('cloudSyncStatus').textContent=tr('cloudSyncConflict');
}
function cancelSyncReview(){
  clearSyncReview();
  call('cloudSyncCancel').catch(()=>{});
}
async function runSync(decisions,command='cloudSyncRun'){
  const password=$('cloudSyncPassword').value;
  $('cloudSyncPassword').value='';
  if(!password&&!cloudState.remembered&&!(command==='cloudSyncRun'&&cloudState.automatic?.enabled))throw Error('Password required');
  clearSyncReview();
  const generation=syncGeneration;
  const result=await call(command,{...passwordOptions(password),selection:cloudSelection('cloudSync'),...decisions});
  if(generation!==syncGeneration){await call('cloudSyncCancel');return;}
  if(result.status==='synchronized'){
    rememberFeedback=result.credentialWarning?'cloudCredentialWarning':null;
    $('cloudSyncStatus').textContent=tr('cloudSyncDone');await refresh();return;
  }
  if(result.status==='conflict'||result.status==='initial-conflict'||result.status==='fork-conflict'){showSyncReview(result);return;}
  $('cloudSyncStatus').textContent=result.status==='fork'?tr('cloudSyncFork'):
    ['review-expired','local-changed','remote-changed'].includes(result.status)?tr('cloudSyncRetry'):tr('cloudSyncFailed')+' ('+result.status+')';
}
$('cloudSyncRun').onclick=()=>cloudRun(()=>runSync({}));
$('cloudSyncEnable').onclick=()=>cloudRun(()=>runSync({},'cloudSyncEnable'));
$('cloudSyncDisable').onclick=async()=>{
  try{await call('cloudSyncDisable');cloudState={...cloudState,automatic:{enabled:false,running:false,status:'disabled'}};clearSyncReview();renderSyncControls();await refreshCloudStatus();}
  catch(e){$('cloudError').textContent=e.message;}
};
$('cloudSyncResolve').onclick=()=>cloudRun(async()=>{
  const decisions=collectSyncChoices(syncReview,syncChoices);
  if(decisions)await runSync(decisions);
});
$('cloudSyncCancel').onclick=cancelSyncReview;
for(const suffix of Object.values(cloudCategoryIds))$('cloudSync'+suffix).onchange=cancelSyncReview;

const renderModelPreferences=attachModelPreferences($('modelPreferencesPanel'),chrome.storage.local);
const refreshIntelligence=attachIntelligence($('intelligencePanel'),call);
// Start rendering only after all controls and state have been initialized.
chrome.storage.onChanged.addListener((changes,area)=>{if(area==='local'&&changes.watchdog)refresh().catch(e=>notice(e.message));});setInterval(()=>refresh().catch(e=>notice(e.message)),10000);refresh().catch(e=>notice(e.message));
