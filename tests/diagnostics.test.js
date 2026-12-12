import test from 'node:test';
import assert from 'node:assert/strict';
import {diagnosticSettings,tabHealth,observeDiagnostic,diagnosticAlerts} from '../diagnostics.js';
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
