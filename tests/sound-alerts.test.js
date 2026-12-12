import test from 'node:test';
import assert from 'node:assert/strict';
import {soundAlertSettings,shouldSound,attentionEventTypes} from '../sound-alerts.js';
const normal={mode:'running',state:'WAITING',reason:'GH_WAIT',githubState:{kind:'wait',status:'WAITING'},config:{github:{enabled:true}}};
const github={...normal,state:'WAITING',reason:'GH_UNKNOWN',githubState:{kind:'unknown',reason:'GH_ERROR: network'}};
const tab={...normal,state:'MISSING',reason:'TAB_MISSING',diagnostics:{tabHealth:'unavailable'}};
const pause={...normal,mode:'paused',state:'PAUSED',reason:'SEND_UNCERTAIN'};
test('sounds are strictly opt-in, normalized and specific to event type',()=>{
 assert.deepEqual(soundAlertSettings(),{github:false,tab:false,monitoring:false});
 assert.deepEqual(soundAlertSettings({github:true,tab:1,monitoring:'true',extra:true}),{github:true,tab:false,monitoring:false});
 for(const [agent,key] of [[github,'github'],[tab,'tab'],[pause,'monitoring']]){
   assert.deepEqual(attentionEventTypes(agent),[key]);
   assert.equal(shouldSound(normal,agent,{}),false);
   assert.equal(shouldSound(normal,agent,{[key]:true}),true);
   assert.equal(shouldSound(normal,agent,{[key==='github'?'tab':'github']:true}),false);
 }
});
test('unchanged categories do not repeat and resolved problems can alert again',()=>{
 const settings={github:true,tab:true,monitoring:true};
 assert.equal(shouldSound(github,{...github,cycles:7},settings),false);
 assert.equal(shouldSound(github,{...github,githubState:{kind:'unknown',reason:'GH_ERROR: timeout'}},settings),false);
 assert.equal(shouldSound(github,normal,settings),false);
 assert.equal(shouldSound(normal,github,settings),true);
 assert.equal(shouldSound(github,tab,settings),true);
 assert.equal(shouldSound(normal,{...pause,archivedAt:1},settings),false);
});

test('GitHub sound covers monitored stopped polling failures without repeating',()=>{
 const review={...normal,mode:'stopped',state:'STOPPED',reason:'GH_STOP',githubState:{kind:'stop',status:'REVIEW'}};
 const failed={...review,githubState:{kind:'unknown',reason:'GH_ERROR: network'}};
 const settings={github:true};
 assert.equal(shouldSound(review,failed,settings),true);
 assert.equal(shouldSound(failed,{...failed,githubState:{kind:'unknown',reason:'GH_ERROR: timeout'}},settings),false);
 assert.equal(shouldSound(review,failed,{tab:true,monitoring:true}),false);
 assert.equal(shouldSound(review,{...failed,reason:'USER'},settings),false);
 assert.equal(shouldSound(review,{...failed,archivedAt:1},settings),false);
 assert.equal(shouldSound(failed,review,settings),false);
 assert.equal(shouldSound(review,failed,settings),true);
});
