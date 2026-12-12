import {mkdir,readFile,open,rename,unlink} from 'node:fs/promises';
import {dirname} from 'node:path';
import {randomUUID} from 'node:crypto';
import {initialState} from './core.mjs';

export function validateState(value) {
  if (!value || value.schema!==1) throw new Error('Unsupported inventory schema');
  for(const key of ['events','agents','decisions','commands']){
    if (!value[key] || typeof value[key]!=='object' || Array.isArray(value[key]))
      throw new Error('Invalid inventory section: '+key);
  }
  return value;
}

// One service process per state file. Serialize transactions within the process.
export async function openStore(path) {
  await mkdir(dirname(path),{recursive:true,mode:0o700});
  let state;
  try {state=validateState(JSON.parse(await readFile(path,'utf8')));}
  catch(error){if(error.code!=='ENOENT')throw error;state=initialState();}
  let tail=Promise.resolve();
  async function persist(next){
    validateState(next);
    const temporary=path+'.'+randomUUID()+'.tmp';
    let handle;
    try {
      handle=await open(temporary,'wx',0o600);
      await handle.writeFile(JSON.stringify(next)+'\n','utf8');
      await handle.sync();
      await handle.close();handle=null;
      await rename(temporary,path);
    } finally {
      if(handle) await handle.close();
      await unlink(temporary).catch(error=>{if(error.code!=='ENOENT')throw error;});
    }
  }
  return {
    snapshot:()=>structuredClone(state),
    transact(fn){
      const work=tail.then(async()=>{
        const next=await fn(structuredClone(state));
        await persist(next);
        state=structuredClone(next);
        return structuredClone(state);
      });
      tail=work.catch(()=>{});
      return work;
    }
  };
}
