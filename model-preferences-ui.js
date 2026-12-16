import {MODEL_PREFERENCES_KEY,SUGGESTED_ROLES,MODEL_CHOICES,REASONING_CHOICES,normalizePreferences,normalizeRole,rolePreference,updatePreference} from './model-preferences.js';

// Uses storage.local for a separate, optional device preference, never watchdog state.
export function attachModelPreferences(root,storage){
  const $=id=>root.querySelector('#'+id);
  let entries=[],loaded=false,busy=false,feedback='',language='sk';
  const labels={
    en:{heading:'Model preferences',intro:'Save recommendations by role. Choose the actual model and reasoning in ChatGPT; availability varies by account, project and model.',role:'Role',model:'Preferred model',reasoning:'Preferred reasoning level',save:'Save preference',clear:'Clear preference',empty:'Not set',saved:'Preference saved locally.',cleared:'Preference cleared.',loadFailed:'Could not read local preferences. Retry loading.',saveFailed:'Could not save preference.',retry:'Retry loading',usage:'Usage and efficiency',usageUnknown:'Remaining allowance, reset time, actual model, token use and credit cost: unavailable in AgentMason.',usageHelp:'Check ChatGPT Settings → Usage for account limits. Local cycle and timing statistics in developer mode measure observed monitoring activity, not model usage or cost.',pause:'Pause / Resume controls monitoring only; they do not stop or resume ChatGPT generation.',manual:'Model changes are manual; no automatic switching or usage-triggered pause is configured.',roleRequired:'Enter a role before saving.',defaults:'Suggested: Terra for routine development, QA and coordination; Luna for routine records, Sol for difficult work, Astra for exceptional complexity. These are recommendations, not saved choices.'},
    sk:{heading:'Preferencie modelov',intro:'Uložte odporúčania podľa roly. Skutočný model a úroveň uvažovania vyberte v ChatGPT; dostupnosť závisí od účtu, projektu a modelu.',role:'Rola',model:'Preferovaný model',reasoning:'Preferovaná úroveň uvažovania',save:'Uložiť preferenciu',clear:'Vymazať preferenciu',empty:'Nenastavené',saved:'Preferencia uložená lokálne.',cleared:'Preferencia vymazaná.',loadFailed:'Nepodarilo sa načítať lokálne preferencie. Skúste znova.',saveFailed:'Nepodarilo sa uložiť preferenciu.',retry:'Načítať znova',usage:'Spotreba a efektivita',usageUnknown:'Zostávajúci limit, čas obnovy, skutočný model, tokeny a náklady na kredity: v AgentMason nedostupné.',usageHelp:'Limity účtu nájdete v ChatGPT Nastavenia → Spotreba (Usage). Lokálne štatistiky cyklov a časov vo vývojárskom režime merajú pozorovanú aktivitu monitorovania, nie spotrebu ani náklady modelu.',pause:'Pause / Resume ovláda len monitorovanie; nezastavuje ani neobnovuje generovanie v ChatGPT.',manual:'Model sa mení ručne; automatická zmena modelu ani pauza podľa spotreby nie sú nastavené.',roleRequired:'Pred uložením zadajte rolu.',defaults:'Odporúčanie: Terra na bežný vývoj, QA a koordináciu; Luna na rutinnú evidenciu, Sol na náročnú prácu, Astra na výnimočne zložité úlohy. Nejde o uložené voľby.'}
  };
  const t=k=>labels[language][k];
  const option=value=>{const el=document.createElement('option');el.value=value;return el;};
  $('modelChoices').replaceChildren(...MODEL_CHOICES.map(option));
  $('reasoningChoices').replaceChildren(...REASONING_CHOICES.map(option));
  const controls=['modelRole','preferredModel','preferredReasoning','saveModelPreference','clearModelPreference'];
  function render(){
    for(const el of root.querySelectorAll('[data-mp]'))el.textContent=t(el.dataset.mp);
    for(const id of controls)$(id).disabled=!loaded||busy;
    $('retryModelPreferences').hidden=loaded;
    $('retryModelPreferences').disabled=busy;
    $('modelPreferenceFeedback').textContent=feedback?t(feedback):'';
    const roles=[...new Set([...SUGGESTED_ROLES,...entries.map(item=>item.role)])].sort();
    $('modelRoleChoices').replaceChildren(...roles.map(option));
    $('modelPreferenceRows').replaceChildren(...roles.map(role=>{
      const row=document.createElement('tr'),item=rolePreference(entries,role);
      for(const value of [role,item.model||t('empty'),item.reasoning||t('empty')]){
        const cell=document.createElement('td');cell.textContent=value;row.append(cell);
      }
      return row;
    }));
  }
  function fill(){
    const item=rolePreference(entries,$('modelRole').value);
    $('preferredModel').value=item.model;
    $('preferredReasoning').value=item.reasoning;
  }
  async function load(){
    busy=true;feedback='';render();
    try{entries=normalizePreferences((await storage.get(MODEL_PREFERENCES_KEY))[MODEL_PREFERENCES_KEY]);loaded=true;fill();}
    catch{loaded=false;feedback='loadFailed';}
    finally{busy=false;render();}
  }
  async function save(clear=false){
    if(!loaded||busy)return;
    const role=normalizeRole($('modelRole').value);
    if(!role){feedback='roleRequired';render();return;}
    const input={role,model:clear?'':$('preferredModel').value,reasoning:clear?'':$('preferredReasoning').value};
    busy=true;feedback='';render();
    try{
      // Re-read to preserve changes to other roles made in another dashboard.
      const current=(await storage.get(MODEL_PREFERENCES_KEY))[MODEL_PREFERENCES_KEY];
      const next=updatePreference(current,input);
      await storage.set({[MODEL_PREFERENCES_KEY]:next});
      entries=next;$('modelRole').value=role;fill();feedback=clear?'cleared':'saved';
    }catch{feedback='saveFailed';}
    finally{busy=false;render();}
  }
  $('modelRole').addEventListener('change',()=>{fill();feedback='';render();});
  $('modelPreferenceForm').addEventListener('submit',e=>{e.preventDefault();void save();});
  $('clearModelPreference').onclick=()=>save(true);
  $('retryModelPreferences').onclick=load;
  void load();
  return lang=>{const next=lang==='en'?'en':'sk';if(next!==language){language=next;render();}};
}
