import test from 'node:test';
import assert from 'node:assert/strict';
import {syncReviewFields,collectSyncChoices} from '../sync-review-ui.js';

test('initial review has no implicit choice and requires the original ticket',()=>{
  const result={status:'initial-conflict',ticket:'review-1',summary:{local:{profiles:1},remote:{profiles:2}}};
  assert.deepEqual(syncReviewFields(result),[{key:'initial',local:{profiles:1},remote:{profiles:2}}]);
  assert.equal(collectSyncChoices(result,{}),null);
  assert.deepEqual(collectSyncChoices(result,{initial:'remote'}),{ticket:'review-1',initialChoice:'remote'});
});
test('all displayed choices must be explicit; unrelated choices are not submitted',()=>{
  const result={status:'conflict',ticket:'review-2',conflicts:[{key:'preference:theme',local:'dark',remote:'light'},{key:'optional:githubToken',category:'githubToken',local:'present',remote:'present'}]};
  assert.equal(collectSyncChoices(result,{'preference:theme':'local'}),null);
  assert.equal(collectSyncChoices(result,{'preference:theme':'local','optional:githubToken':'invalid'}),null);
  assert.deepEqual(collectSyncChoices(result,{'preference:theme':'local','optional:githubToken':'remote',extra:'local'}),{ticket:'review-2',choices:{'preference:theme':'local','optional:githubToken':'remote'}});
});
test('missing categories, absent tickets, forks and expired reviews never submit decisions',()=>{
  const missing={status:'conflict',ticket:'review-3',conflicts:[{key:'optional:history',kind:'remote-category-missing'}]};
  assert.equal(syncReviewFields(missing)[0].blocked,true);
  assert.equal(collectSyncChoices(missing,{'optional:history':'remote'}),null);
  for(const result of [null,{status:'initial-conflict'},{status:'fork',ticket:'review-4'},{status:'review-expired',ticket:'review-5'}]){
    assert.deepEqual(syncReviewFields(result),[]);
    assert.equal(collectSyncChoices(result,{initial:'local'}),null);
  }
});

test('fork review submits only explicitly selected displayed head IDs',()=>{
  const result={status:'fork-conflict',ticket:'fork-1',conflicts:[{key:'theme',options:[{head:'a',value:'dark'},{head:'b',value:'light'}]},{key:'language',options:[{head:'b',value:'sk'},{head:'c',value:'en'}]}]};
  assert.equal(syncReviewFields(result).length,2);
  assert.equal(collectSyncChoices(result,{theme:'a'}),null);
  assert.equal(collectSyncChoices(result,{theme:'a',language:'a'}),null);
  assert.deepEqual(collectSyncChoices(result,{theme:'a',language:'c',extra:'b'}),{ticket:'fork-1',forkChoices:{theme:'a',language:'c'}});
});
