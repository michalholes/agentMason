import test from 'node:test';
import assert from 'node:assert/strict';
import {observeAlertDiagnostic,observeDiagnostic,observeDraftDiagnostic} from '../diagnostics.js';
import {advance,recoverDraftPause} from '../core.js';
const tab={status:'complete'};
const blocked=(category,blockingReason)=>({kind:'blocked',reason:'UI_ALERT',alertObservation:{category,blockingReason,text:'fictional-secret',id:'fictional-id'}});
test('alert diagnostic keeps only allowed category/reason pairs and timestamp',()=>{
 for(const [category,reason] of [['blocking-dialog','alert-dialog'],['blocking-dialog','modal-dialog'],['approval-control','explicit-approval-control'],['alert','ambiguous-alert']]){
  const probe=blocked(category,reason);
  const expected={category,blockingReason:reason,checkedAt:10};
  assert.deepEqual(observeAlertDiagnostic(probe,10),expected);
  assert.deepEqual(observeDiagnostic(null,tab,probe,10).alertObservation,expected);
  assert.deepEqual(observeDraftDiagnostic(null,tab,probe,10).alertObservation,expected);
 }
 for(const probe of [blocked('fictional-secret','fictional-id'),blocked('alert','modal-dialog'),{kind:'blocked',reason:'UI_ALERT'}]){
  assert.deepEqual(observeAlertDiagnostic(probe,10),{category:'unknown',blockingReason:'unknown',checkedAt:10});
 }
 assert.equal(observeAlertDiagnostic({kind:'idle'},10),null);
 assert.equal(observeDiagnostic(null,null,blocked('alert','ambiguous-alert'),10).alertObservation,undefined);
 const previous=observeDiagnostic(null,tab,blocked('alert','ambiguous-alert'),10);
 assert.deepEqual(observeDiagnostic(previous,null,{kind:'missing'},11).alertObservation,previous.alertObservation);
 assert.equal(observeDiagnostic(previous,tab,{kind:'idle'},12).alertObservation,undefined);
});
test('categorical observation never authorizes recovery or changes a blocked state',()=>{
 const running={mode:'running',state:'CHECKING',config:{maxCycles:0},cycles:0};
 for(const probe of [blocked('alert','ambiguous-alert'),blocked('blocking-dialog','modal-dialog'),blocked('approval-control','explicit-approval-control'),{kind:'blocked',reason:'UI_ALERT'}]){
  const result=advance(running,probe,{kind:'ready',status:'ACTIVE'},10);
  assert.equal(result.mode,'paused');assert.equal(result.reason,'UI_ALERT');
  const draft={...running,mode:'paused',state:'PAUSED',reason:'DRAFT_PRESENT'};
  const paused=recoverDraftPause(draft,probe,10);
  assert.equal(paused.reason,'UI_ALERT');
  assert.equal(recoverDraftPause(paused,{kind:'idle',draftAbsent:true},11),paused);
 }
});
