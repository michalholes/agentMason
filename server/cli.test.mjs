import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,writeFile,symlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';

test('CLI executes through a symlinked release directory',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'am-cli-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const current=join(dir,'current');
  await symlink(dirname(dirname(fileURLToPath(import.meta.url))),current,'dir');
  const config=join(dir,'config.json');
  const state=join(dir,'state.json');
  await writeFile(config,JSON.stringify({owner:{userId:'12',chatId:'12'},projects:{Example:{repository:'example/repo',queuePath:'coordination/QUEUE.json'}}}));
  const command=action=>[join(current,'server','cli.mjs'),config,state,action];
  const report={eventId:'symlink-1',project:'Example',packageId:'EX-001',role:'A08',status:'Decision required',summary:'Synthetic',nextStep:'Review'};
  const ingest=spawnSync(process.execPath,command('ingest'),{input:JSON.stringify(report)+'\n',encoding:'utf8'});
  assert.equal(ingest.status,0,ingest.stderr);
  assert.deepEqual(JSON.parse(ingest.stdout),{status:'accepted',duplicate:false});
  const decisions=spawnSync(process.execPath,command('decisions'),{encoding:'utf8'});
  assert.equal(decisions.status,0,decisions.stderr);
  assert.equal(JSON.parse(decisions.stdout)[0].report.eventId,'symlink-1');
});
