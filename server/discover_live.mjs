// Live conversation discovery check: reads the signed-in conversation list and
// reports only the outcome per agent key. No message is sent and no title or
// identifier is printed for anything but a unique match.
import {readFile} from 'node:fs/promises';
import {createBrowserAdapter} from './browser.mjs';

const [configPath,...queries]=process.argv.slice(2);
const config=JSON.parse(await readFile(configPath,'utf8'));
const browser=createBrowserAdapter(config.browser);
for(const query of queries){
  const started=Date.now();
  const outcome=await browser.discover(query);
  const line={query,status:outcome.status,
    matched:typeof outcome.stableId==='string',
    reason:outcome.reason??null,detail:outcome.detail??null,
    ms:Date.now()-started};
  console.log(JSON.stringify(line));
}
