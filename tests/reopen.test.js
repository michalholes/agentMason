import test from 'node:test';
import assert from 'node:assert/strict';
import {newAgent,transition,advance,isGithubStopped,canReopen,reopenAgent,reserveSignal,evaluateGithub} from '../core.js';
const ready={kind:'ready',status:'ACTIVE',reason:'GH_READY'},terminal={kind:'stop',status:'REVIEW',reason:'GH_STOP'};
const idle=(id)=>({kind:'idle',signalId:id,signalReason:id?undefined:'SIGNAL_MISSING'});
const make=(opts={})=>({...transition(newAgent('https://chatgpt.com/c/reopen-fixture',1,{autoContinue:true,delay:0,packageId:'EX-001',github:{enabled:true,repo:'fixture/repo',issue:'1'},...opts},1),'start',2),cycles:3,lastSent:100,consumedSignals:['used']});
const stop=(a=make(),p=idle('old'))=>advance(a,p,terminal,200);

test('GitHub stop records prior marker; reopening retains counts, configuration and send history',()=>{
 const a=stop();assert.ok(isGithubStopped(a));assert.equal(a.stopSignalId,'old');
 const b=reopenAgent(a,ready,300);assert.equal(b.mode,'running');assert.equal(b.state,'CHECKING');assert.equal(b.cycles,3);assert.equal(b.lastSent,100);assert.equal(b.id,a.id);assert.deepEqual(b.config,a.config);assert.deepEqual(b.consumedSignals,['used']);assert.equal(b.readySince,null);
 assert.equal(advance(b,idle('old'),ready,301).reason,'SIGNAL_BEFORE_REOPEN');
 assert.equal(advance(b,idle('used'),ready,301).reason,'SIGNAL_CONSUMED');
 const c=advance(b,idle('new'),ready,301);assert.equal(c.state,'READY');assert.equal(reserveSignal(c,302).dispatch.signalId,'new');
});
test('a definitive marker-free stop allows a new marker already present at reopen',()=>{
 const a=stop(make(),idle(null));assert.equal(a.stopSignalKnown,true);assert.equal(a.stopSignalId,null);
 const b=reopenAgent(a,ready,300);assert.equal(b.reopenNeedsBaseline,false);assert.equal(advance(b,idle('new'),ready,301).state,'READY');
});
test('legacy stop without a snapshot suppresses ambiguous first marker and then accepts a fresh one',()=>{
 const a=stop();delete a.stopSignalId;delete a.stopSignalKnown;
 const b=reopenAgent(a,ready,300);assert.equal(b.reopenNeedsBaseline,true);
 let c=advance(b,{kind:'busy'},ready,301);assert.equal(c.reopenNeedsBaseline,true);
 c=advance(c,{kind:'idle',signalReason:'SIGNAL_RESPONSE_BODY_MISSING'},ready,302);assert.equal(c.reopenNeedsBaseline,true);
 c=advance(c,idle('possibly-old'),ready,303);assert.equal(c.reason,'SIGNAL_BEFORE_REOPEN');assert.equal(c.reopenNeedsBaseline,false);
 c=advance(c,idle('new'),ready,304);assert.equal(c.state,'READY');
});
test('unknown stop followed by a definitive empty marker snapshot can later proceed',()=>{
 const a=stop(make(),{kind:'missing'});assert.equal(a.stopSignalKnown,false);
 let b=reopenAgent(a,ready,300);b=advance(b,idle(null),ready,301);assert.equal(b.reopenNeedsBaseline,false);assert.equal(b.reason,'SIGNAL_MISSING');assert.equal(advance(b,idle('new'),ready,302).state,'READY');
});
test('only explicit mapped readiness reopens GitHub stops',()=>{
 const a=stop();for(const gh of [null,terminal,{kind:'unknown',reason:'GH_ERROR'}, {kind:'wait',status:'WAITING',reason:'GH_WAIT'}, {kind:'ready',status:'WAITING',reason:'DEPENDENCIES_READY'}, {kind:'ready',status:'UNMAPPED',reason:'GH_READY'}])assert.equal(reopenAgent(a,gh),a);
 assert.ok(canReopen(a,{...ready,status:'READY'}));
});
test('manual stop, pause, uncertainty, unstarted and cycle limit do not reopen',()=>{
 const a=stop();for(const x of [transition(a,'stop'),transition(a,'pause'),{...a,mode:'paused',state:'PAUSED',reason:'SEND_UNCERTAIN'},{...a,reason:'MAX_CYCLES'}, {...a,reason:''},{...a,dispatch:{signalId:'old'}},{...a,pending:true},{...a,config:{...a.config,maxCycles:3}},{...a,config:{...a.config,github:{...a.config.github,enabled:false}}}])assert.equal(reopenAgent(x,ready),x);
});
test('reopened monitoring still honors blocked UI and generating state',()=>{
 const a=reopenAgent(stop(),ready,300);assert.equal(advance(a,{kind:'blocked',reason:'UI_ALERT'},ready,301).mode,'paused');assert.equal(advance(a,{kind:'busy'},ready,301).state,'GENERATING');assert.equal(advance(a,{kind:'missing'},ready,301).state,'MISSING');
});
test('reopened monitoring honors normal cooldown and reservation safeguards',()=>{
 const a=reopenAgent(stop(make({delay:10})),ready,300);
 const b=advance(a,idle('new'),ready,301);assert.equal(b.state,'COOLDOWN');assert.equal(advance(b,idle('new'),ready,10301).state,'READY');
 assert.throws(()=>reserveSignal({...b,state:'READY',readySignal:'old'}));assert.throws(()=>reserveSignal({...b,state:'READY',reopenNeedsBaseline:true}));
});
test('closed issue remains authoritative and reopened issue must also have explicit ready status',()=>{
 const a=make();const g=a.config.github;const gh=evaluateGithub(g,'EX-001',null,{state:'closed',labels:['ACTIVE']});const b=advance(a,idle(null),gh,200);assert.equal(b.reason,'ISSUE_CLOSED');assert.ok(isGithubStopped(b));assert.equal(reopenAgent(b,gh),b);assert.equal(reopenAgent(b,evaluateGithub(g,'EX-001',null,{state:'open',labels:['REVIEW']})),b);assert.equal(reopenAgent(b,evaluateGithub(g,'EX-001',null,{state:'open',labels:['ACTIVE']})).mode,'running');
});
test('repeated reopening does not forget previously excluded markers',()=>{
 let a=reopenAgent(stop(),ready,300);a=advance(a,idle('second-old'),terminal,400);a=reopenAgent(a,ready,500);
 for(const id of ['old','second-old'])assert.equal(advance(a,idle(id),ready,501).reason,'SIGNAL_BEFORE_REOPEN');assert.equal(advance(a,idle('fresh'),ready,501).state,'READY');
});
test('manual review mode reopens monitoring but cannot reserve an automatic send',()=>{
 const a=reopenAgent(stop(make({autoContinue:false}),idle(null)),ready,300);const b=advance(a,idle('new'),ready,301);assert.equal(b.state,'READY');assert.equal(b.reason,'REVIEW_REQUIRED');assert.throws(()=>reserveSignal(b));
});
