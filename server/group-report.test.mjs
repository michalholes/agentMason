import test from 'node:test';
import assert from 'node:assert/strict';
import {GROUP_REPORT_PREFIX,parseGroupReport} from './group-report.mjs';
import {applyReport,initialState} from './core.mjs';

const source={userId:'1234',chatId:'-5678'};
const projects={Example:{repository:'example/repo',queuePath:'coordination/QUEUE.json'}};
const body='Example | EX-001 | A08\nWaiting for Continue\nSummary: Synthetic report\nNext step: Review';
const observedLegacyBody='Example | EX-001 | A08 — Remote agent management\nStatus: Waiting for Continue\nSynthetic unlabelled summary\nNext: Review';
const versionedBody=GROUP_REPORT_PREFIX+'Project: Example\nPackage: EX-001\nRole: A08\nStatus: Waiting for Continue\nSummary: Synthetic report\nNext step: Review';
const fixture=(extra={})=>({message_id:42,chat:{type:'group',id:-5678},from:{id:1234,is_bot:true},text:body,...extra});
const parse=(message,config=source)=>parseGroupReport(message,config,projects);

test('offline group fixture becomes a report with stable message identity',()=>{
  const report=parse(fixture());
  assert.deepEqual(report,{eventId:'tg-group:-5678:42',project:'Example',packageId:'EX-001',role:'A08',status:'Waiting for Continue',summary:'Synthetic report',nextStep:'Review'});
  assert.deepEqual(parse(fixture({chat:{type:'supergroup',id:-5678},text:body.replaceAll('\n','\r\n')})),report);
  const first=applyReport(initialState(),report,'2026-01-01T00:00:00Z');
  assert.equal(first.duplicate,false);
  assert.equal(applyReport(first.state,report,'2026-01-01T00:00:01Z').duplicate,true);
  assert.deepEqual(first.state.commands,{});
});
test('versioned group notification parses all continuation-protocol fields',()=>{
  const report=parse(fixture({text:versionedBody.replaceAll('\n','\r\n')}));
  assert.deepEqual(report,{eventId:'tg-group:-5678:42',project:'Example',packageId:'EX-001',role:'A08',status:'Waiting for Continue',summary:'Synthetic report',nextStep:'Review'});
  assert.equal(parse(fixture({text:versionedBody.replace('Summary: Synthetic report','Summary: Synthetic: report')})).summary,'Synthetic: report');
});
test('legacy producer layout accepts labelled status and an unlabelled summary',()=>{
  const report=parse(fixture({text:observedLegacyBody}));
  assert.deepEqual(report,{eventId:'tg-group:-5678:42',project:'Example',packageId:'EX-001',role:'A08',status:'Waiting for Continue',summary:'Synthetic unlabelled summary',nextStep:'Review'});
  assert.equal(parse(fixture({text:observedLegacyBody.replace('Status:','Stav:')})).status,'Waiting for Continue');
});
test('offline parser rejects mismatched or forwarded group fixture sources',()=>{
  for(const message of [
    fixture({chat:{type:'group',id:-9999}}),
    fixture({chat:{type:'private',id:-5678}}),
    fixture({from:{id:9999,is_bot:true}}),
    fixture({from:{id:1234,is_bot:false}}),
    fixture({forward_origin:{type:'user'}}),
    fixture({forward_date:123}),
    fixture({via_bot:{id:1234}}),
    fixture({is_automatic_forward:true}),
    fixture({sender_chat:{id:-5678}}),
    fixture({message_id:0})
  ])assert.equal(parse(message),null);
  assert.equal(parseGroupReport(fixture(),null,projects),null);
  assert.equal(parse(fixture(),{...source,chatId:'5678'}),null);
});
test('offline parser rejects unrelated text and malformed or ambiguous reports',()=>{
  for(const text of [
    '/status',
    'Continue',
    body.replace('Example','Other'),
    body.replace('EX-001','EX'),
    body.replace('A08','owner'),
    body.replace('Waiting for Continue','Run command'),
    body.replace('Summary: Synthetic report','Summary:'),
    body+'\nNext: Another step',
    body.replace('Synthetic report','x'.repeat(2001)),
    versionedBody.replace('AM_GROUP_REPORT_V1','AM_GROUP_REPORT_V2'),
    versionedBody.replace('Next step: Review','Next: Review'),
    versionedBody+'\nextra line'
  ])assert.equal(parse(fixture({text})),null);
});
test('report summary and next step remain inert data',()=>{
  const report=parse(fixture({text:body.replace('Synthetic report','/open Example/EX-001/A08').replace('Review','/check')}));
  assert.equal(report.summary,'/open Example/EX-001/A08');
  assert.equal(report.nextStep,'/check');
  const state=applyReport(initialState(),report,'2026-01-01T00:00:00Z').state;
  assert.deepEqual(state.commands,{});
});

test('group reports reject whitespace-only summaries in both wire formats',()=>{
  for(const whitespace of ['',' ','  ','\t',' \t ','\u00a0','\u2003']){
    for(const text of [
      body.replace('Summary: Synthetic report','Summary: '+whitespace),
      body.replace('Summary: Synthetic report','Zhrnutie: '+whitespace),
      body.replace('Summary: Synthetic report',whitespace),
      versionedBody.replace('Summary: Synthetic report','Summary: '+whitespace)
    ])assert.equal(parse(fixture({text})),null,JSON.stringify(text));
  }
});
test('nonempty labelled summaries retain original text for event deduplication',()=>{
  for(const text of [
    body.replace('Summary: Synthetic report','Summary:  Synthetic report  '),
    body.replace('Summary: Synthetic report','Zhrnutie:  Synthetic report  '),
    versionedBody.replace('Summary: Synthetic report','Summary:  Synthetic report  ')
  ])assert.equal(parse(fixture({text})).summary,' Synthetic report  ');
});
test('group reports reject whitespace-only next steps',()=>{
  for(const whitespace of ['',' ','\t','\u00a0']){
    for(const text of [
      body.replace('Next step: Review','Next step: '+whitespace),
      observedLegacyBody.replace('Next: Review','Next: '+whitespace),
      versionedBody.replace('Next step: Review','Next step: '+whitespace)
    ])assert.equal(parse(fixture({text})),null);
  }
});
