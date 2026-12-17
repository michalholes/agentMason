import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,writeFile,chmod,symlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {readTelegramTokenFile,runPollLoop} from './daemon.mjs';

const token='123456:ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnop';

async function tempDir(t){
  const dir=await mkdtemp(join(tmpdir(),'am-daemon-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  return dir;
}

test('Telegram token loader requires a private regular file owned by the service user',async t=>{
  const dir=await tempDir(t);
  const path=join(dir,'token');
  await writeFile(path,token,{mode:0o600});
  assert.equal(await readTelegramTokenFile(path),token);
  await chmod(path,0o644);
  await assert.rejects(readTelegramTokenFile(path),/permissions are unsafe/);
  const link=join(dir,'token-link');
  await symlink(path,link);
  await assert.rejects(readTelegramTokenFile(link),/permissions are unsafe/);
});

test('persistent poll loop retries failures without logging their messages and stops cleanly',async()=>{
  let stopping=false;
  let calls=0;
  const retries=[];
  const errors=[];
  await runPollLoop(async()=>{
    calls++;
    if(calls===1)throw new Error('do not expose details');
    stopping=true;
  },{
    isStopping:()=>stopping,
    retryMs:5000,
    delay:async ms=>{retries.push(ms);},
    onFailure:name=>errors.push(name)
  });
  assert.equal(calls,2);
  assert.deepEqual(retries,[5000]);
  assert.deepEqual(errors,['Error']);
});
