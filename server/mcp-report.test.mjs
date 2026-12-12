import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const script=fileURLToPath(new URL('./mcp-report.mjs',import.meta.url));
const config={owner:{userId:'12',chatId:'12'},projects:{Example:{repository:'example/repo',queuePath:'coordination/QUEUE.json'}}};
const report={eventId:'mcp-fixture-1',project:'Example',packageId:'EX-001',role:'A08',status:'Working',summary:'Synthetic report',nextStep:'Review'};
const rpc=(id,method,params)=>({jsonrpc:'2.0',id,method,params});
const init=[rpc(1,'initialize',{protocolVersion:'2025-11-25',capabilities:{},clientInfo:{name:'fixture',version:'1'}}),{jsonrpc:'2.0',method:'notifications/initialized'}];
const call=(id,args,name='report_status')=>rpc(id,'tools/call',{name,arguments:args});
async function exchange(configPath,statePath,requests){
  const child=spawn(process.execPath,[script,configPath,statePath],{stdio:['pipe','pipe','pipe']});
  let stdout='',stderr='';
  child.stdout.on('data',c=>stdout+=c);child.stderr.on('data',c=>stderr+=c);
  const closed=new Promise((resolve,reject)=>{child.on('error',reject);child.on('close',resolve);});
  child.stdin.end(requests.map(r=>typeof r==='string'?r:JSON.stringify(r)).join('\n')+'\n');
  assert.equal(await closed,0,stderr);
  assert.equal(stderr,'');
  return stdout.trim().split('\n').map(JSON.parse);
}
test('report-only MCP persists factual records without exposing action tools',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'am-mcp-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const cfg=join(dir,'config.json'),state=join(dir,'state.json');
  await writeFile(cfg,JSON.stringify(config));
  const results=await exchange(cfg,state,[
    'bad JSON',call(0,report),...init,rpc(2,'tools/list'),call(3,report),
    call(4,report),call(5,{...report,summary:'changed'}),
    call(6,{...report,eventId:'other',project:'Unknown'}),
    call(7,{...report,eventId:'extra',command:'continue'}),
    call(8,report,'run_command'),rpc(9,'unknown')
  ]);
  assert.equal(results[0].error.code,-32700);
  const byId=id=>results.find(r=>r.id===id);
  assert.equal(byId(0).error.code,-32002);
  assert.equal(byId(1).result.protocolVersion,'2025-11-25');
  assert.deepEqual(byId(2).result.tools.map(t=>t.name),['report_status']);
  const outcome=id=>JSON.parse(byId(id).result.content[0].text);
  assert.equal(outcome(3).status,'recorded');
  assert.equal(outcome(4).status,'duplicate');
  for(const id of [5,6,7])assert.equal(byId(id).result.isError,true);
  assert.equal(byId(8).error.code,-32602);
  assert.equal(byId(9).error.code,-32601);
  const stored=JSON.parse(await readFile(state,'utf8'));
  assert.equal(Object.keys(stored.events).length,1);
  assert.deepEqual(stored.agents['Example/EX-001/A08'].report,report);
  assert.deepEqual(stored.commands,{});
  const restarted=await exchange(cfg,state,[...init,call(10,report)]);
  assert.equal(JSON.parse(restarted.find(r=>r.id===10).result.content[0].text).status,'duplicate');
});
