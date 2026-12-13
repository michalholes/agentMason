// Dashboard-only presentation; all GitHub reads are explicit user requests.
import {localHistory,cycleStatistics,historyCsv} from './history-intelligence.js';
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
const strings={
 en:{heading:'Project intelligence',overview:'GitHub queue snapshot (read-only)',profile:'Project',load:'Load queue',loading:'Loading…',noProfile:'No configured GitHub project.',error:'Unable to read queue.',empty:'No queue snapshot loaded.',snapshot:'Snapshot',total:'Packages',review:'Review backlog',unmonitored:'Without monitored conversation',ambiguous:'Ambiguous package identities',id:'Package',status:'Queue status',deps:'Dependencies',monitored:'Monitored conversations',issue:'Issue',pr:'PR',missing:'Missing',invalid:'Invalid',ambiguousLink:'Ambiguous',unknown:'Unknown',linksHint:'Links are validated against repository metadata; remote existence is not checked. Queue status is distinct from conversation status.',history:'Local cycle history',all:'All projects',unassigned:'Unknown project',from:'From (UTC)',to:'To (UTC)',confirmed:'Confirmed sends',auto:'Automatic',manual:'User confirmed',inferred:'Inferred send-to-send intervals',mean:'Mean interval',observed:'Observed busy-to-idle intervals',observedMean:'Mean observed busy interval',unknownCount:'Confirmed sends without project attribution',day:'Day (UTC)',count:'Confirmed sends',export:'Export CSV',historyHint:'Counts are confirmed send events in retained history, not completed responses. Project attribution and send-to-send intervals are inferred from current inventory; intervals include waiting time, not measured generation duration. Busy-to-idle intervals measure recorded observations, not the exact start or end of generation.',badRange:'Invalid date range.',none:'No matching history.',invalidDeps:'Invalid dependencies',unresolved:'Unresolved'},
 sk:{heading:'Projektový prehľad',overview:'Snímka fronty GitHub (iba na čítanie)',profile:'Projekt',load:'Načítať frontu',loading:'Načítava sa…',noProfile:'Nie je nastavený projekt GitHub.',error:'Frontu sa nepodarilo načítať.',empty:'Snímka fronty ešte nebola načítaná.',snapshot:'Snímka',total:'Balíky',review:'Čakajú na kontrolu',unmonitored:'Bez sledovanej konverzácie',ambiguous:'Nejednoznačné identifikátory balíkov',id:'Balík',status:'Stav fronty',deps:'Závislosti',monitored:'Sledované konverzácie',issue:'Issue',pr:'PR',missing:'Chýba',invalid:'Neplatný',ambiguousLink:'Nejednoznačný',unknown:'Neznáme',linksHint:'Odkazy sú validované podľa metadát repozitára; existencia vzdialeného objektu nie je overená. Stav fronty nie je stavom konverzácie.',history:'Lokálna história cyklov',all:'Všetky projekty',unassigned:'Neznámy projekt',from:'Od (UTC)',to:'Do (UTC)',confirmed:'Potvrdené odoslania',auto:'Automatické',manual:'Potvrdené používateľom',inferred:'Odvodené intervaly medzi odoslaniami',mean:'Priemerný interval',observed:'Pozorované intervaly od generovania po nečinnosť',observedMean:'Priemerný pozorovaný interval',unknownCount:'Potvrdené odoslania bez priradenia projektu',day:'Deň (UTC)',count:'Potvrdené odoslania',export:'Export CSV',historyHint:'Počítajú sa potvrdené odoslania v zachovanej histórii, nie dokončené odpovede. Priradenie projektu a intervaly medzi odoslaniami sú odvodené z aktuálnej evidencie; interval zahŕňa čakanie, nie meraný čas generovania. Interval generovania vychádza z časov pozorovania, nie presného začiatku a konca.',badRange:'Neplatný rozsah dátumov.',none:'Žiadne zodpovedajúce udalosti.',invalidDeps:'Neplatné závislosti',unresolved:'Nevyriešené'}
};
function options(select,entries){
  const previous=select.value;
  select.replaceChildren(...entries.map(([value,label])=>{const o=el('option',label);o.value=value;return o;}));
  select.value=entries.some(([value])=>value===previous)?previous:(entries[0]?.[0]||'');
}
function labeled(text,control){const label=el('label');const title=el('span',text);label.append(title,control);return {label,title};}
function table(headers,rows){
  const t=el('table'),head=el('thead'),body=el('tbody'),hr=el('tr');
  hr.append(...headers.map(h=>el('th',h)));head.append(hr);
  for(const cells of rows){const row=el('tr');for(const cell of cells){const td=el('td');if(cell!==null&&typeof cell==='object')td.append(cell);else td.textContent=String(cell??'—');row.append(td);}body.append(row);}
  t.append(head,body);const scroll=el('div',null,'scroll');scroll.append(t);return scroll;
}
function linkCell(link,t){
  if(link.state!=='validated')return t[link.state==='ambiguous'?'ambiguousLink':link.state]||t.unknown;
  const a=el('a','#'+link.number);a.href=link.url;a.target='_blank';a.rel='noopener noreferrer';return a;
}
function range(from,to,project){
  const start=from?Date.parse(from+'T00:00:00Z'):0;
  const end=to?Date.parse(to+'T23:59:59.999Z'):8640000000000000;
  if(!Number.isFinite(start)||!Number.isFinite(end)||start>end)return null;
  return {project,from:start,to:end};
}
// Bind a snapshot to the effective queue source and field interpretation, not
// merely the profile ID (which persists across profile edits).
function queueBinding(profile){
  const g=profile?.github;
  if(!profile?.id||!g?.enabled||!g.path)return '';
  return JSON.stringify([profile.id,g.repo,g.branch,g.path,g.collection,g.idField,
    g.statusField,g.dependencyField,profile.issueField||'issue']);
}
export function attachIntelligence(panel,call){
  const heading=el('h2'),overviewTitle=el('h3'),historyTitle=el('h3'),project=el('select'),historyProject=el('select'),from=el('input'),to=el('input');
  from.type=to.type='date';
  const projectLabel=labeled('',project),historyLabel=labeled('',historyProject),fromLabel=labeled('',from),toLabel=labeled('',to);
  const load=el('button'),download=el('button'),overview=el('div'),history=el('div'),linkHint=el('p',null,'hint'),historyHint=el('p',null,'hint');
  overview.setAttribute('role','status');
  const controls=el('div',null,'bulk');controls.append(projectLabel.label,load);
  const historyControls=el('div',null,'bulk');historyControls.append(historyLabel.label,fromLabel.label,toLabel.label,download);
  panel.append(heading,overviewTitle,controls,linkHint,overview,historyTitle,historyControls,historyHint,history);
  let snapshot=null,result=null,resultBinding='',binding='',request=0,busy=false,error=false;
  function syncBinding(){
    const next=queueBinding((snapshot?.profiles||[]).find(p=>p.id===project.value));
    if(next===binding)return;
    binding=next;request++;busy=false;error=false;result=null;resultBinding='';
  }
  const tr=()=>strings[snapshot?.language==='sk'?'sk':'en'];
  function drawOverview(){
    const t=tr();load.disabled=busy||!binding;
    overview.replaceChildren();
    if(!binding){overview.textContent=t.noProfile;return;}
    if(busy){overview.textContent=t.loading;return;}
    if(error){overview.textContent=t.error;return;}
    if(!result||resultBinding!==binding){overview.textContent=t.empty;return;}
    const summary=el('p',[t.snapshot+': '+new Date(result.at).toLocaleString(snapshot.language),
      t.total+': '+result.total,t.review+': '+result.reviewBacklog,t.unmonitored+': '+result.withoutMonitoredConversation,
      t.ambiguous+': '+result.ambiguousPackages].join(' · '));
    overview.append(summary,el('p',Object.entries(result.statuses).map(([k,v])=>k+': '+v).join(' · ')),
      table([t.id,t.status,t.deps,t.monitored,t.issue,t.pr],result.packages.map(p=>[
        p.id||t.unknown,p.status,p.validDependencies?(p.dependencies.join(', ')||'—')+(p.unresolvedDependencies.length?' ('+t.unresolved+': '+p.unresolvedDependencies.join(', ')+')':''):t.invalidDeps,
        p.monitoredCount??t.unknown,linkCell(p.issue,t),linkCell(p.pr,t)])));
  }
  function drawHistory(){
    const t=tr(),filters=range(from.value,to.value,historyProject.value);
    history.replaceChildren();download.disabled=!filters;
    if(!filters){history.textContent=t.badRange;return;}
    const rows=localHistory(snapshot.history||[],snapshot.agents||[],snapshot.profiles||[]),s=cycleStatistics(rows,filters);
    history.append(el('p',[t.confirmed+': '+s.confirmedSends,t.auto+': '+s.automatic,t.manual+': '+s.userConfirmed,t.unknownCount+': '+s.unknownProject].join(' · ')),
      el('p',t.inferred+': '+s.inferredIntervals+' · '+t.mean+': '+(s.meanInferredIntervalMs==null?'—':(s.meanInferredIntervalMs/1000).toLocaleString(snapshot.language,{maximumFractionDigits:1})+' s')));
    history.append(el('p',t.observed+': '+s.observedBusyIntervals+' · '+t.observedMean+': '+(s.meanObservedBusyMs==null?'—':(s.meanObservedBusyMs/1000).toLocaleString(snapshot.language,{maximumFractionDigits:1})+' s')));
    if(s.daily.length)history.append(table([t.day,t.count],s.daily.map(d=>[d.day,d.count])));
    else history.append(el('p',t.none,'hint'));
  }
  project.onchange=()=>{syncBinding();drawOverview();};
  load.onclick=async()=>{
    syncBinding();if(!binding||busy)return;
    const current=++request,id=project.value,source=binding;busy=true;error=false;result=null;resultBinding='';drawOverview();
    const isCurrent=()=>current===request&&source===binding;
    try{const response=await call('projectOverview',{profileId:id});if(isCurrent()){result=response;resultBinding=source;}}
    catch{if(isCurrent())error=true;}
    finally{if(isCurrent()){busy=false;drawOverview();}}
  };
  for(const control of [historyProject,from,to])control.onchange=drawHistory;
  download.onclick=()=>{
    const filters=range(from.value,to.value,historyProject.value);if(!filters)return;
    const rows=localHistory(snapshot.history||[],snapshot.agents||[],snapshot.profiles||[]);
    const url=URL.createObjectURL(new Blob([historyCsv(rows,filters)],{type:'text/csv;charset=utf-8'}));
    const a=el('a');a.href=url;a.download='agentmason-events.csv';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
  return function refresh(value){
    snapshot=value;const t=tr();heading.textContent=t.heading;overviewTitle.textContent=t.overview;historyTitle.textContent=t.history;
    projectLabel.title.textContent=historyLabel.title.textContent=t.profile;fromLabel.title.textContent=t.from;toLabel.title.textContent=t.to;
    load.textContent=t.load;download.textContent=t.export;linkHint.textContent=t.linksHint;historyHint.textContent=t.historyHint;
    const profiles=snapshot.profiles||[];
    options(project,profiles.filter(p=>p.github?.enabled&&p.github?.path).map(p=>[p.id,p.name]));
    syncBinding();
    options(historyProject,[['',t.all],['__unknown__',t.unassigned],...profiles.map(p=>[p.id,p.name])]);
    drawOverview();drawHistory();
  };
}
