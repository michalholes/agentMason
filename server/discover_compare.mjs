// Live check: does discovery resolve the same conversation an owner attested?
import {readFile} from 'node:fs/promises';
import {createBrowserAdapter} from './browser.mjs';

const [configPath,statePath]=process.argv.slice(2);
const config=JSON.parse(await readFile(configPath,'utf8'));
const state=JSON.parse(await readFile(statePath,'utf8'));
const browser=createBrowserAdapter(config.browser);
const pairs=[['AgentMason/AM-020/A08','AM-020'],['AgentMason/AM-007/A04','AM-007'],
             ['AgentMason/AM-021/A09','AM-021']];
for(const [key,query] of pairs){
  const found=await browser.discover(query);
  const attested=state.identities?.[key]?.stableId??null;
  console.log(JSON.stringify({key,status:found.status,
    discovered:typeof found.stableId==='string',
    attested:attested!==null,
    sameConversation:Boolean(attested&&found.stableId===attested)}));
}
