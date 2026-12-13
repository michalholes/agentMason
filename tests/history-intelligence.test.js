import test from 'node:test';
import assert from 'node:assert/strict';
import {localHistory,selectHistory,cycleStatistics,csvCell,historyCsv} from '../history-intelligence.js';
const p={id:'p1',name:'Example project',github:{repo:'example/project'}};
const a={id:'a1',config:{packageId:'EX-001',name:'Worker',github:{repo:'example/project'}}};
const h=(at,event,extra={})=>({at,agent:'Worker',packageId:'EX-001',event,...extra});
test('counts confirmed sends, not reservations or observed state changes',()=>{
  const rows=localHistory([h(6000,'sent'),h(5000,'READY: SIGNAL_READY'),h(4000,'GENERATING: '),
    h(3000,'SIGNAL_SENT'),h(2000,'SIGNAL_RESERVED'),h(1000,'acknowledgeSent')],[a],[p]);
  const s=cycleStatistics(rows);
  assert.equal(s.confirmedSends,3);assert.equal(s.automatic,1);assert.equal(s.userConfirmed,2);
  assert.equal(s.inferredIntervals,2);assert.equal(s.meanInferredIntervalMs,2500);
  assert.deepEqual(s.daily,[{day:'1970-01-01',count:3}]);
  assert.equal(cycleStatistics(rows,{project:'p1',from:2000,to:5000}).confirmedSends,1);
});
test('does not infer intervals across interruption or ambiguous inventory',()=>{
  const history=[h(1000,'SIGNAL_SENT'),h(2000,'pause'),h(3000,'sent')];
  assert.equal(cycleStatistics(localHistory(history,[a],[p])).inferredIntervals,0);
  const rows=localHistory(history,[a,{...a,id:'a2'}],[p]);
  assert.equal(rows[0].attribution,'unknown');
  assert.equal(cycleStatistics(rows,{project:'__unknown__'}).confirmedSends,2);
  assert.equal(cycleStatistics(rows).inferredIntervals,0);
});
test('legacy history with missing or ambiguous project attribution is not silently assigned',()=>{
  assert.equal(localHistory([h(1,'sent')],[],[p])[0].projectId,'');
  assert.equal(localHistory([h(1,'sent')],[a],[p,{...p,id:'p2'}])[0].projectId,'');
  assert.equal(localHistory([h(-1,'sent'),h(Infinity,'sent')],[a],[p]).length,0);
  assert.equal(selectHistory(localHistory([h(1,'sent')],[a],[p]),{project:'p2'}).length,0);
});
test('CSV only contains projected fields, quotes and escapes formulas',()=>{
  const rows=localHistory([h(1000,'UNKNOWN: secret reason',{token:'private-token',prompt:'private-prompt'}),h(2000,'sent')],[a],[{...p,name:' =SUM(1,2)'}]);
  const csv=historyCsv(rows);
  assert.match(csv,/time_utc/);assert.match(csv,/"' =SUM\(1,2\)"/);
  assert.doesNotMatch(csv,/private-token|private-prompt|secret reason|Worker|a1|p1/);
  assert.match(csv,/"UNKNOWN"/);assert.match(csv,/"EX-001"/);
  assert.equal(csvCell('a,"b"'),'"a,""b"""');
  for(const s of ['=1','+1','-1','@A','\t1','\r1','  =2'])assert.ok(csvCell(s).startsWith('"\''));
  assert.equal(historyCsv(rows,{from:2000}).split('\r\n').length,3);
});

test('measured observation intervals remain separate from inferred send intervals',()=>{
  const rows=localHistory([h(1000,'sent'),h(2000,'GENERATING: '),h(5000,'COOLDOWN: '),h(6000,'READY: SIGNAL_READY'),h(7000,'sent')],[a],[p]);
  const s=cycleStatistics(rows,{project:'p1'});
  assert.equal(s.observedBusyIntervals,1);assert.equal(s.meanObservedBusyMs,3000);
  assert.equal(s.meanInferredIntervalMs,6000);
});
test('global stop interrupts project-filtered timing',()=>{
  const rows=localHistory([h(1000,'sent'),h(2000,'GENERATING: '),h(3000,'ALL stop',{agent:'',packageId:''}),h(4000,'READY: SIGNAL_READY'),h(5000,'sent')],[a],[p]);
  const s=cycleStatistics(rows,{project:'p1'});
  assert.equal(s.confirmedSends,2);assert.equal(s.observedBusyIntervals,0);assert.equal(s.inferredIntervals,0);
});
