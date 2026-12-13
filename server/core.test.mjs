import test from 'node:test';
import assert from 'node:assert/strict';
import {initialState,applyReport,parseOwnerCommand,reconcileAgent} from './core.mjs';

const report={eventId:'synthetic-1',project:'Example',packageId:'EX-001',role:'A08',status:'Waiting for Continue',summary:'Synthetic',nextStep:'Review'};
const time='2026-01-01T00:00:00Z';
const owner={userId:'12',chatId:'12'};
const update=(text,from={id:12,is_bot:false})=>({update_id:1,message:{chat:{type:'private',id:12},from,text}});

test('report identity and duplicate detection',()=>{
  const {state}=applyReport(initialState(),report,time);
  assert.equal(state.agents['Example/EX-001/A08'].report.status,'Waiting for Continue');
  assert.equal(applyReport(state,report,time).duplicate,true);
  assert.throws(()=>applyReport(state,{...report,summary:'changed'},time),/Conflicting/);
});
test('malformed report rejected',()=>{
  for(const raw of [null,{}, {...report,packageId:'invalid'}, {...report,status:'/open'}]){
    assert.throws(()=>applyReport(initialState(),raw,time));
  }
});
test('decision is recorded separately',()=>{
  const {state}=applyReport(initialState(),{...report,status:'Decision required'},time);
  assert.equal(Object.keys(state.decisions).length,1);
});
test('owner commands are explicit, not inferred from reports',()=>{
  assert.equal(parseOwnerCommand(update('/open Example/EX-001/A08'),owner).action,'open');
  assert.equal(parseOwnerCommand(update('/open'),owner),null);
  assert.equal(parseOwnerCommand(update('/continue Example/EX-001/A08'),owner).action,'continue');
  assert.equal(parseOwnerCommand(update('/continue'),owner),null);
  assert.equal(parseOwnerCommand(update('/continue Example/EX-001/A08 now'),owner),null);
  assert.equal(parseOwnerCommand(update('Waiting for Continue'),owner),null);
  assert.equal(parseOwnerCommand(update('/status',{id:13,is_bot:false}),owner),null);
  assert.equal(parseOwnerCommand(update('/status',{id:12,is_bot:true}),owner),null);
  const forwarded=update('/status'); forwarded.message.forward_origin={type:'user'};
  assert.equal(parseOwnerCommand(forwarded,owner),null);
});
test('GitHub status is separate from report status',()=>{
  const {state}=applyReport(initialState(),report,time);
  const record=state.agents['Example/EX-001/A08'];
  const reconciled=reconcileAgent(record,{packages:[{id:'EX-001',role:'A08',status:'DONE'}]});
  assert.equal(reconciled.githubStatus,'DONE');
  assert.equal(reconciled.report.status,'Waiting for Continue');
  assert.equal(reconcileAgent(record,null).githubAvailability,'unavailable');
  assert.equal(reconcileAgent(record,{packages:[]}).githubAvailability,'unmatched');
});
