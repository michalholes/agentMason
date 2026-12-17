import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openStore} from './store.mjs';
import {applyReport} from './core.mjs';
import {recordIdentity,recordDiscoveredIdentity,localIdentity} from './identity.mjs';

test('manual identity is persistent, unique, and never an execution result',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'am-identity-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const path=join(dir,'state.json');
  const store=await openStore(path);
  const time='2026-01-01T00:00:00Z';
  const base={eventId:'id-one',project:'Example',packageId:'EX-001',role:'A08',status:'Waiting for Continue',summary:'Synthetic',nextStep:'Review'};
  await store.transact(state=>applyReport(state,base,time).state);
  await store.transact(state=>applyReport(state,{...base,eventId:'id-two',packageId:'EX-002'},time).state);
  const key='Example/EX-001/A08';
  const evidence={stableId:'fixture-one',verifiedAt:time,supervisorVerified:true};
  assert.equal(localIdentity(store.snapshot(),key).status,'unverified');
  await assert.rejects(recordIdentity(store,key,{...evidence,supervisorVerified:false}));
  await assert.rejects(recordIdentity(store,'Example/EX-999/A08',evidence));
  await recordIdentity(store,key,evidence);
  await assert.rejects(recordIdentity(store,'Example/EX-002/A08',evidence));
  const recovered=await openStore(path);
  assert.deepEqual(localIdentity(recovered.snapshot(),key),{status:'owner-attested',stableId:'fixture-one',verifiedAt:time,source:'manual-supervisor'});
  assert.equal(recovered.snapshot().agents[key].report.status,'Waiting for Continue');
});

test('a discovered conversation is recorded as such and never overrides an attestation',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'am-discovery-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const store=await openStore(join(dir,'state.json'));
  const time='2026-01-01T00:00:00Z';
  const report={eventId:'disc-one',project:'Example',packageId:'EX-001',role:'A08',
    status:'Waiting for Continue',summary:'Synthetic',nextStep:'Review'};
  await store.transact(state=>applyReport(state,report,time).state);
  await store.transact(state=>applyReport(state,{...report,eventId:'disc-two',packageId:'EX-002'},time).state);
  const key='Example/EX-001/A08';
  await assert.rejects(recordDiscoveredIdentity(store,key,{stableId:'bad id!',verifiedAt:time}));
  await recordDiscoveredIdentity(store,key,{stableId:'conv-a',verifiedAt:time});
  assert.deepEqual(localIdentity(store.snapshot(),key),{status:'discovered',stableId:'conv-a',
    verifiedAt:time,source:'auto-discovery'});
  // Re-discovery may update its own record but never another agent's conversation.
  await assert.rejects(recordDiscoveredIdentity(store,'Example/EX-002/A08',{stableId:'conv-a',verifiedAt:time}));
  await recordDiscoveredIdentity(store,key,{stableId:'conv-b',verifiedAt:time});
  assert.equal(localIdentity(store.snapshot(),key).stableId,'conv-b');
  // An owner attestation is authoritative: discovery cannot replace it.
  await recordIdentity(store,key,{stableId:'conv-c',verifiedAt:time,supervisorVerified:true});
  await assert.rejects(recordDiscoveredIdentity(store,key,{stableId:'conv-d',verifiedAt:time}));
  assert.deepEqual(localIdentity(store.snapshot(),key),{status:'owner-attested',stableId:'conv-c',
    verifiedAt:time,source:'manual-supervisor'});
});
