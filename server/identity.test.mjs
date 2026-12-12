import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openStore} from './store.mjs';
import {applyReport} from './core.mjs';
import {recordIdentity,localIdentity} from './identity.mjs';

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
