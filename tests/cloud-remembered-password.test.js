import test from 'node:test';
import assert from 'node:assert/strict';
import {createRememberedPasswordStore} from '../cloud-remembered-password.js';

function fixture(){
  const data={};let trusted=false;
  const storage={
    async setAccessLevel({accessLevel}){assert.equal(accessLevel,'TRUSTED_CONTEXTS');trusted=true;},
    async get(k){assert.ok(trusted);return {[k]:structuredClone(data[k])};},
    async set(value){assert.ok(trusted);Object.assign(data,structuredClone(value));},
    async remove(k){assert.ok(trusted);delete data[k];}
  };
  return {storage,data};
}
test('default absent, explicit local save survives store recreation, forget removes it',async()=>{
  const {storage,data}=fixture();
  const first=createRememberedPasswordStore(storage);
  assert.equal(await first.has('fictional-a'),false);
  assert.deepEqual(data,{});
  await first.save('fictional-a','fictional-password');
  const restarted=createRememberedPasswordStore(storage);
  assert.equal(await restarted.has('fictional-a'),true);
  assert.equal(await restarted.read('fictional-a'),'fictional-password');
  await restarted.clear();
  assert.equal(await first.has('fictional-a'),false);
  assert.deepEqual(data,{});
});
test('account isolation and explicit account change clears old credential',async()=>{
  const {storage,data}=fixture(),store=createRememberedPasswordStore(storage);
  await store.save('fictional-a','fictional-password');
  assert.equal(await store.read('fictional-b'),null);
  await store.confirmAccount('fictional-a');
  assert.equal(await store.has('fictional-a'),true);
  await store.confirmAccount('fictional-b');
  assert.deepEqual(data,{});
});
test('invalid input and untrusted storage cannot silently persist a credential',async()=>{
  const {storage,data}=fixture(),store=createRememberedPasswordStore(storage);
  await assert.rejects(store.save('','fictional-password'),/Confirmed account/);
  await assert.rejects(store.save('fictional-a','short'),/recovery password/);
  assert.deepEqual(data,{});
  const denied=createRememberedPasswordStore({...storage,setAccessLevel:async()=>{throw Error('denied');}});
  await assert.rejects(denied.save('fictional-a','fictional-password'),/denied/);
  assert.deepEqual(data,{});
});
