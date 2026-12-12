import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {readFile,mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {prepareDriveTestManifest,extensionIdFromPublicKey} from '../scripts/prepare-drive-test-manifest.mjs';
import {driveConfigured,DRIVE_SCOPE,DRIVE_ORIGIN} from '../drive-account.js';

const manifest={manifest_version:3,name:'AgentMason',version:'0.3.14',permissions:['storage','tabs'],host_permissions:['https://chatgpt.com/*'],optional_host_permissions:['https://api.github.com/*']};
const config={clientId:'123456789-fictional-test.apps.googleusercontent.com',registeredExtensionId:'a'.repeat(32),installedExtensionId:'a'.repeat(32)};
test('local test manifest adds only approved OAuth configuration and permissions',()=>{
  const result=prepareDriveTestManifest(manifest,config);
  assert.equal(driveConfigured(result),true);
  assert.deepEqual(result,{...manifest,permissions:['storage','tabs','identity'],optional_host_permissions:['https://api.github.com/*',DRIVE_ORIGIN],oauth2:{client_id:config.clientId,scopes:[DRIVE_SCOPE]}});
  assert.equal(Object.hasOwn(manifest,'oauth2'),false);
  assert.deepEqual(prepareDriveTestManifest(result,config),result);
});
test('mismatched or missing observed identity is rejected without changing manifest',()=>{
  assert.throws(()=>prepareDriveTestManifest(manifest,{...config,installedExtensionId:'b'.repeat(32)}),/do not match/);
  assert.throws(()=>prepareDriveTestManifest(manifest,{...config,installedExtensionId:''}),/IDs are required/);
  assert.throws(()=>prepareDriveTestManifest(manifest,{...config,clientId:'invalid'}),/client ID/);
  assert.throws(()=>prepareDriveTestManifest({...manifest,host_permissions:[DRIVE_ORIGIN]},config),/optional/);
  assert.throws(()=>prepareDriveTestManifest({...manifest,oauth2:{client_id:'different',scopes:[DRIVE_SCOPE]}},config),/differs/);
});
test('existing public key is preserved and checked against observed extension identity',()=>{
  const {publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});
  const key=publicKey.export({type:'spki',format:'der'}).toString('base64');
  const id=extensionIdFromPublicKey(key);
  assert.match(id,/^[a-p]{32}$/);
  assert.equal(prepareDriveTestManifest({...manifest,key},{...config,installedExtensionId:id,registeredExtensionId:id}).key,key);
  const mismatch=id==='a'.repeat(32)?'b'.repeat(32):'a'.repeat(32);
  assert.throws(()=>prepareDriveTestManifest({...manifest,key},{...config,installedExtensionId:mismatch,registeredExtensionId:mismatch}),/public key does not match/);
});
test('CLI generates a separate file and refuses to overwrite inputs or existing output',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'am-oauth-fixture-'));
  try{
    const source=join(dir,'manifest.json'),privateConfig=join(dir,'private.json'),out=join(dir,'generated.json');
    await writeFile(source,JSON.stringify(manifest));await writeFile(privateConfig,JSON.stringify(config));
    const args=['scripts/prepare-drive-test-manifest.mjs',source,privateConfig];
    const run=target=>execFileSync(process.execPath,[...args,target],{stdio:'pipe'});
    run(out);
    assert.deepEqual(JSON.parse(await readFile(source,'utf8')),manifest);
    assert.deepEqual(JSON.parse(await readFile(out,'utf8')),prepareDriveTestManifest(manifest,config));
    assert.throws(()=>run(source));
    assert.throws(()=>run(out));
  }finally{await rm(dir,{recursive:true,force:true});}
});
