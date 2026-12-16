import {test} from 'node:test';
import assert from 'node:assert/strict';
import {normalizePreferences,normalizeRole,rolePreference,updatePreference,MODEL_PREFERENCES_KEY} from '../model-preferences.js';

test('new installation has no asserted preferences or measured model',()=>{
  assert.deepEqual(normalizePreferences(undefined),[]);
  assert.deepEqual(rolePreference([], 'a01'),{role:'A01',model:'',reasoning:''});
  assert.equal(MODEL_PREFERENCES_KEY,'dashboardModelPreferences');
});
test('role lookup and edits are case-insensitive, independent, and support custom choices',()=>{
  const source=[{role:'a01',model:'Terra',reasoning:'Light'},{role:'A02',model:' Sol ',reasoning:'High'}];
  const next=updatePreference(source,{role:' a01 ',model:'Custom model',reasoning:'Medium'});
  assert.deepEqual(rolePreference(next,'A01'),{role:'A01',model:'Custom model',reasoning:'Medium'});
  assert.deepEqual(rolePreference(next,'a02'),{role:'A02',model:'Sol',reasoning:'High'});
  assert.equal(source[0].model,'Terra');
  assert.equal(normalizeRole(' records '),'RECORDS');
});
test('clearing one preference does not touch other choices or invent defaults',()=>{
  const next=updatePreference([{role:'A01',model:'Luna'},{role:'A02',reasoning:'High'}],{role:'a01'});
  assert.deepEqual(next,[{role:'A02',model:'',reasoning:'High'}]);
  assert.throws(()=>updatePreference(next,{role:' ',model:'Sol'}),/ROLE_REQUIRED/);
});
test('malformed local values and duplicate roles are handled without prototype keys as object properties',()=>{
  assert.deepEqual(normalizePreferences({A01:'Sol'}),[]);
  const values=normalizePreferences([null,42,{role:'bad',model:123},{role:'A01',model:'Luna'},{role:'a01',model:'Terra'}, {role:'__proto__',model:'custom'}]);
  assert.equal(rolePreference(values,'a01').model,'Terra');
  assert.equal(rolePreference(values,'__proto__').model,'custom');
  assert.equal(values.length,2);
});
