import test from 'node:test';
import assert from 'node:assert/strict';
import {PROFILE_TEMPLATE} from '../profiles.js';
import {exportConfiguration} from '../portability.js';
import {mergeConfiguration} from '../cloud-merge.js';
import {manualDriveBackups} from '../drive-backups.js';
import {encryptBackup} from '../encrypted-backup.js';

const p={...structuredClone(PROFILE_TEMPLATE),id:'fictional',name:'Example',github:{...structuredClone(PROFILE_TEMPLATE.github),repo:'example/project',path:'queue.json'}};
const base=()=>exportConfiguration({profiles:[p],language:'sk',theme:'system'});
test('independent preference and profile changes merge',()=>{
  const b=base(),l=structuredClone(b),r=structuredClone(b);
  l.preferences.theme='dark';r.preferences.language='en';
  l.profiles[0].name='Changed';r.profiles[0].defaults.delay=20;
  const m=mergeConfiguration(b,l,r);
  assert.deepEqual(m.conflicts,[]);
  assert.deepEqual(m.configuration.preferences,{language:'en',theme:'dark'});
  assert.equal(m.configuration.profiles[0].name,'Changed');
  assert.equal(m.configuration.profiles[0].defaults.delay,20);
});
test('overlapping changes and delete/edit require explicit choice',()=>{
  const b=base(),l=structuredClone(b),r=structuredClone(b);
  l.profiles[0].name='Local';r.profiles[0].name='Remote';
  assert.equal(mergeConfiguration(b,l,r).configuration,null);
  assert.equal(mergeConfiguration(b,l,r).conflicts[0].key,'profile:fictional.name');
  assert.equal(mergeConfiguration(b,l,r,{'profile:fictional.name':'remote'}).configuration.profiles[0].name,'Remote');
  l.profiles=[];
  assert.equal(mergeConfiguration(b,l,r).conflicts[0].key,'profile:fictional');
  assert.deepEqual(mergeConfiguration(b,l,r,{'profile:fictional':'local'}).configuration.profiles,[]);
});
const response=data=>({ok:true,status:200,json:async()=>data});
test('manual encrypted backup creates a new app-data file and reads selected snapshot',async()=>{
  const envelope=await encryptBackup({configuration:base()},'password');
  const files=[{id:'one',name:'Backup',appProperties:{kind:'agentmason-manual-v1'}}];
  const calls=[];
  const client=manualDriveBackups(async(url,opts)=>{
    calls.push({url,opts});
    if(opts.method==='POST')return response({id:'new'});
    if(url.includes('alt=media'))return response(envelope);
    return response({files});
  });
  assert.equal((await client.exportBackup(envelope)).id,'new');
  assert.match(calls[0].opts.body,/"parents":\["appDataFolder"\]/);
  assert.ok(calls[0].opts.body.includes(envelope.ciphertext));
  assert.doesNotMatch(calls[0].opts.body,/example\/project/);
  assert.deepEqual(await client.importBackup('one'),envelope);
  assert.equal(new URL(calls[1].url).searchParams.get('spaces'),'appDataFolder');
  await assert.rejects(client.importBackup('other'),/not found/);
  await assert.rejects(client.exportBackup(base()),/Expected encrypted/);
});
test('Drive transport failures do not report success',async()=>{
  const client=manualDriveBackups(async()=>({ok:false,status:403}));
  await assert.rejects(client.list(),/403/);
});
