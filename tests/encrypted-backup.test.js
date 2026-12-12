import test from 'node:test';
import assert from 'node:assert/strict';
import {encryptBackup,decryptBackup,isEncryptedBackup} from '../encrypted-backup.js';
import {createLocalBackup,readLocalBackup,previewLocalBackup,applyLocalBackup} from '../local-backup.js';
const state={profiles:[],language:'sk',theme:'system',token:'SYNTHETIC_OWN_TOKEN',agents:[{id:'synthetic-agent'}],history:[{event:'synthetic-history'}]};
test('password boundary, no truncation and authenticated round trip',async()=>{
  await assert.rejects(encryptBackup({a:1},'1234567'),/8 characters/);
  const a=await encryptBackup({a:1},'12345678');
  assert.equal(isEncryptedBackup(a),true);
  assert.deepEqual(await decryptBackup(a,'12345678'),{a:1});
  await assert.rejects(decryptBackup(a,'123456789'),/Incorrect password/);
  const b=await encryptBackup({a:1},'12345678');
  assert.notEqual(a.salt,b.salt);assert.notEqual(a.iv,b.iv);assert.notEqual(a.ciphertext,b.ciphertext);
});
test('modified ciphertext and unsupported envelope fail',async()=>{
  const a=await encryptBackup({a:1},'password');
  const bytes=Uint8Array.from(atob(a.ciphertext),c=>c.charCodeAt(0));bytes[0]^=1;
  await assert.rejects(decryptBackup({...a,ciphertext:btoa(String.fromCharCode(...bytes))},'password'),/damaged/);
  await assert.rejects(decryptBackup({...a,iterations:1},'password'),/Unsupported/);
});
test('local backups include optional credential only when explicitly selected',async()=>{
  const omitted=await createLocalBackup(state,'password');
  assert.equal(Object.hasOwn(await readLocalBackup(omitted,'password'),'githubToken'),false);
  const included=await createLocalBackup(state,'password',true);
  assert.doesNotMatch(JSON.stringify(included),/SYNTHETIC|synthetic-agent|synthetic-history/);
  const payload=await readLocalBackup(included,'password');
  assert.equal(payload.githubToken,state.token);
  assert.deepEqual(Object.keys(payload.configuration),['format','version','profiles','preferences']);
  const target={...state,token:'EXISTING_SYNTHETIC',theme:'dark'};
  const preview=previewLocalBackup(payload,target);
  assert.equal(preview.changes.credential,'replace');
  assert.doesNotMatch(JSON.stringify(preview),/SYNTHETIC/);
  assert.equal(applyLocalBackup(payload,target,preview.revision).token,target.token);
  assert.equal(applyLocalBackup(payload,target,preview.revision,true).token,state.token);
  assert.equal(target.theme,'dark');
  assert.equal(target.token,'EXISTING_SYNTHETIC');
});
test('invalid decrypted configuration does not modify existing state',async()=>{
  const invalid=await encryptBackup({configuration:{version:999},githubToken:'SYNTHETIC'},'password');
  const before=structuredClone(state);
  await assert.rejects(readLocalBackup(invalid,'password'),/Unsupported/);
  assert.deepEqual(state,before);
});
