import test from 'node:test';
import assert from 'node:assert/strict';
import {createSyncReview} from '../cloud-sync-review.js';

const snapshot=()=>({local:{theme:'dark'},previousBase:{ciphertext:'fixture'},head:{id:'r1',payload:{theme:'light'}}});
const conflict={status:'conflict',conflicts:[{key:'preference:theme'}]};
const empty={initialChoice:undefined,choices:{}};
function setup(){let n=0;return createSyncReview(()=>String(++n));}
test('choices require a current ticket and exact reviewed state',()=>{
  const review=setup(),s=snapshot();
  assert.equal(review.decisions(s,{choices:{'preference:theme':'local'}}),null);
  const ticket=review.issue(s,conflict,empty);
  assert.equal(review.decisions({...s,head:{...s.head,id:'r2'}},{ticket,choices:{'preference:theme':'local'}}),null);
  assert.equal(review.decisions(s,{ticket,choices:{'preference:theme':'local'}}),null);
});
test('review accepts only displayed choices and rejects replay',()=>{
  const review=setup(),s=snapshot();
  let ticket=review.issue(s,conflict,empty);
  assert.equal(review.decisions(s,{ticket,choices:{'preference:language':'remote'}}),null);
  ticket=review.issue(s,conflict,empty);
  const result=review.decisions(s,{ticket,choices:{'preference:theme':'remote'}});
  assert.deepEqual(result,{initialChoice:undefined,choices:{'preference:theme':'remote'}});
  assert.equal(review.decisions(s,{ticket}),null);
});
test('first connection and subsequent category reviews retain accepted decisions',()=>{
  const review=setup(),s=snapshot();
  const first=review.issue(s,{status:'initial-conflict'},empty);
  const accepted=review.decisions(s,{ticket:first,initialChoice:'local'});
  const next=review.issue(s,conflict,accepted);
  assert.deepEqual(review.decisions(s,{ticket:next,choices:{'preference:theme':'remote'}}),
    {initialChoice:'local',choices:{'preference:theme':'remote'}});
});
test('cancel invalidates review and missing category cannot be silently resolved',()=>{
  const review=setup(),s=snapshot();
  let ticket=review.issue(s,conflict,empty);review.cancel();
  assert.equal(review.decisions(s,{ticket}),null);
  ticket=review.issue(s,{status:'conflict',conflicts:[{key:'optional:history',kind:'remote-category-missing'}]},empty);
  assert.equal(review.decisions(s,{ticket,choices:{'optional:history':'local'}}),null);
  assert.deepEqual(review.decisions(s,{}),empty);
});

test('fork choices accept only reviewed heads and carry through subsequent local conflict review',()=>{
  const review=setup(),s={...snapshot(),heads:['a','b']};
  const fork={status:'fork-conflict',conflicts:[{key:'theme',options:[{head:'a'},{head:'b'}]}]};
  let ticket=review.issue(s,fork,empty);
  assert.equal(review.decisions(s,{ticket,forkChoices:{theme:'c'}}),null);
  ticket=review.issue(s,fork,empty);
  assert.equal(review.decisions({...s,heads:['a','c']},{ticket,forkChoices:{theme:'a'}}),null);
  ticket=review.issue(s,fork,empty);
  const accepted=review.decisions(s,{ticket,forkChoices:{theme:'b'}});
  assert.deepEqual(accepted,{...empty,forkChoices:{theme:'b'}});
  ticket=review.issue(s,conflict,accepted);
  assert.deepEqual(review.decisions(s,{ticket,choices:{'preference:theme':'remote'}}),{initialChoice:undefined,choices:{'preference:theme':'remote'},forkChoices:{theme:'b'}});
});
