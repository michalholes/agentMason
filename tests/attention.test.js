import test from 'node:test';
import assert from 'node:assert/strict';
import {attentionReasons,attentionCount,updateAttentionBadge} from '../attention.js';
const agent=(overrides={})=>({mode:'running',state:'WAITING',reason:'GH_WAIT',config:{github:{enabled:true}},githubState:{kind:'wait',status:'WAITING'},...overrides});
test('normal waits, reviews, manual pauses and completed packages are excluded',()=>{
 const rows=[agent(),agent({reason:'SIGNAL_MISSING'}),agent({state:'REVIEW',reason:'USER_REVIEW'}),agent({mode:'paused',state:'PAUSED',reason:'USER'}),agent({mode:'stopped',state:'STOPPED',reason:'GH_STOP',githubState:{kind:'stop',status:'DONE'}}),agent({mode:'stopped',reason:'MAX_CYCLES'}),agent({state:'MISSING',reason:'TAB_MISSING',diagnostics:{tabHealth:'loading'}})];
 assert.equal(attentionCount(rows),0);
});
test('actionable states count each conversation only once',()=>{
 const missing=agent({state:'MISSING',reason:'TAB_MISSING',diagnostics:{tabHealth:'unavailable'},githubState:{kind:'unknown',reason:'GH_UNKNOWN'}});
 assert.equal(attentionReasons(missing).length,3);
 assert.equal(attentionCount([missing,agent({mode:'paused',reason:'SEND_UNCERTAIN'}),agent({mode:'stopped',reason:'GH_STOP',githubState:{kind:'stop',status:'BLOCKED'}})]),3);
});
test('archived and resolved conversations do not require attention',()=>{
 assert.equal(attentionCount([agent({archivedAt:42,mode:'paused',reason:'SEND_UNCERTAIN'}),agent({state:'GENERATING',reason:'',githubState:{kind:'ready',status:'READY'}})]),0);
});
test('badge text clears after resolution and optional API is supported',async()=>{
 const calls=[];const action={setBadgeText:async x=>calls.push(x.text),setBadgeBackgroundColor:async()=>{}};
 assert.equal(await updateAttentionBadge(action,[agent({mode:'paused',reason:'UI_BLOCKED'})]),1);
 assert.equal(await updateAttentionBadge(action,[agent()]),0);
 assert.deepEqual(calls,['1','']);
 assert.equal(await updateAttentionBadge(undefined,[]),0);
});
