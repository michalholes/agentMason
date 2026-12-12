import test from 'node:test';
import assert from 'node:assert/strict';
import {assessWaiting,assessSearch,unavailableBrowser} from './assessment.mjs';
const record={report:{status:'Waiting for Continue'},githubAvailability:'matched',githubStatus:'ACTIVE'};
const evidence={monitoringEnabled:true,profileEnabled:true,githubFresh:true,identityVerified:true};
test('candidate is not execution',()=>{
  const result=assessWaiting(record,evidence);
  assert.equal(result.assessment,'candidate-for-existing-protocol-check');
  assert.equal(result.execution,'not-run');
});
test('duplicates, disabled controls and blocked or unverified records are not candidates',()=>{
  for(const flags of [{duplicate:true},{monitoringEnabled:false},{profileEnabled:false},{githubFresh:false},{identityVerified:false}]){
    assert.equal(assessWaiting(record,{...evidence,...flags}).assessment,'not-candidate');
  }
  for(const status of ['READY','WAITING','BLOCKED','REVIEW','DONE']){
    assert.equal(assessWaiting({...record,githubStatus:status},evidence).assessment,'not-candidate');
  }
});
test('supervised search requires a unique verified stable identity',()=>{
  assert.equal(assessSearch(null,'fixture-1').status,'unavailable');
  assert.equal(assessSearch([],'fixture-1').status,'not-found');
  assert.equal(assessSearch([{stableId:'fixture-1'},{stableId:'fixture-2'}],'fixture-1').status,'ambiguous');
  assert.equal(assessSearch([{stableId:'fixture-1'}],'fixture-1').status,'unverified');
  assert.equal(assessSearch([{stableId:'fixture-1',supervisorVerified:true}],'fixture-1').status,'verified');
});
test('missing browser session cannot produce success',async()=>{
  assert.equal((await unavailableBrowser.check()).status,'unavailable');
  assert.equal((await unavailableBrowser.open()).status,'unavailable');
});
