import test from 'node:test';
import assert from 'node:assert/strict';
import {diagnosticSettings,tabHealth,observeDiagnostic,diagnosticAlerts,draftObservationDue,observeDraftDiagnostic,draftObservationLabel} from '../diagnostics.js';
const tab={status:'complete'},settings={inactivityMinutes:2,generationMinutes:3},now=1000000;
const alerts=(diagnostics,at,health='available',mode='running',s=settings)=>diagnosticAlerts({mode,diagnostics},s,health,at);
test('defaults, configurable thresholds and zero disable',()=>{
 assert.deepEqual(diagnosticSettings(),{inactivityMinutes:15,generationMinutes:30});
 assert.deepEqual(diagnosticSettings({inactivityMinutes:0,generationMinutes:4.7}),{inactivityMinutes:0,generationMinutes:4});
 assert.deepEqual(diagnosticSettings({inactivityMinutes:-1,generationMinutes:'4'}),diagnosticSettings());
});
test('idle duration is observed separately and resets on changed counts',()=>{
 let d=observeDiagnostic(null,tab,{kind:'idle',diagnosticCount:10},now);
 d=observeDiagnostic(d,tab,{kind:'idle',diagnosticCount:10},now+120000);
 assert.deepEqual(alerts(d,now+120000),['INACTIVITY']);assert.equal(d.lastSuccessfulCheck,now+120000);
 assert.deepEqual(alerts(d,now+120000,'available','stopped'),[]);
 assert.deepEqual(alerts(d,now+120000,'available','running',{...settings,inactivityMinutes:0}),[]);
 d=observeDiagnostic(d,tab,{kind:'idle',diagnosticCount:11},now+121000);assert.deepEqual(alerts(d,now+121000),[]);
});
test('generation is measured from the first observed busy check, not inactivity',()=>{
 let d=observeDiagnostic(null,tab,{kind:'busy'},now);
 d=observeDiagnostic(d,tab,{kind:'busy'},now+180000);
 assert.deepEqual(alerts(d,now+180000),['LONG_GENERATION']);
 d=observeDiagnostic(d,tab,{kind:'idle'},now+180001);assert.deepEqual(alerts(d,now+180001),[]);
});
test('discarded, loading and unavailable are distinct; failed checks preserve last success and reset observed duration',()=>{
 let d=observeDiagnostic(null,tab,{kind:'busy'},now);
 assert.equal(tabHealth(null),'unavailable');assert.equal(tabHealth({discarded:true}),'discarded');assert.equal(tabHealth({status:'loading'}),'loading');
 assert.deepEqual(alerts(d,now+180000,'discarded'),['TAB_DISCARDED']);
 assert.deepEqual(alerts(d,now+180000,'unavailable'),['TAB_UNAVAILABLE']);
 assert.deepEqual(alerts(d,now+180000,'loading'),['TAB_LOADING']);
 d=observeDiagnostic(d,tab,{kind:'unknown'},now+180000);
 assert.equal(d.lastSuccessfulCheck,now);assert.deepEqual(alerts(d,now+180000),['PROBE_UNAVAILABLE']);
 d=observeDiagnostic(d,tab,{kind:'busy'},now+180001);assert.deepEqual(alerts(d,now+180001),[]);
});

test('draft diagnostics stay separate, require positive evidence, and respect the observation interval',()=>{
 const a={mode:'paused',reason:'DRAFT_PRESENT',config:{interval:30},lastCheck:now};
 assert.equal(draftObservationLabel(a,'available'),'DRAFT_OBSERVATION_PENDING');
 assert.equal(draftObservationDue(a,false,now+29999),false);
 assert.equal(draftObservationDue(a,false,now+30000),true);
 assert.equal(draftObservationDue(a,true,now),true);
 let d=observeDraftDiagnostic(null,tab,{kind:'blocked',reason:'DRAFT_PRESENT'},now);
 const label=(health='available')=>draftObservationLabel({...a,diagnostics:d},health);
 assert.equal(label(),'DRAFT_PRESENT');
 for(const probe of [{kind:'idle'},{kind:'busy'},{kind:'unknown'},{kind:'blocked',reason:'COMPOSER_DISABLED'}]){
  d=observeDraftDiagnostic(d,tab,probe,now+30000);
  assert.equal(label(),'DRAFT_OBSERVATION_UNVERIFIED');
 }
 d=observeDraftDiagnostic(d,tab,{kind:'blocked',reason:'UI_ALERT'},now+60000);
 assert.equal(label(),'DRAFT_OBSERVATION_ALERT');
 d=observeDraftDiagnostic(d,tab,{kind:'busy',draftAbsent:true},now+90000);
 assert.equal(label(),'DRAFT_OBSERVATION_CLEARED');
 assert.equal(label('discarded'),'DRAFT_OBSERVATION_UNVERIFIED');
 assert.equal(draftObservationDue({...a,diagnostics:d},false,now+90000),false);
 d=observeDraftDiagnostic(d,null,{kind:'missing'},now+120000);
 assert.equal(label(),'DRAFT_OBSERVATION_UNVERIFIED');
 for(const b of [{...a,reason:'USER'},{...a,reason:'UI_ALERT'},{...a,reason:'SEND_UNCERTAIN'},{...a,mode:'stopped'},{...a,archivedAt:1}]){
  assert.equal(draftObservationDue(b,true,now),false);assert.equal(draftObservationLabel(b,'available'),null);
 }
});
