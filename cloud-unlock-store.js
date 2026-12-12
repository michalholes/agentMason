// Browser-session unlock only. Never use storage.local or storage.sync here.
// The password stays in trusted extension memory until disable/disconnect,
// failure, browser restart or extension reload.
import {OPTIONAL_CATEGORIES} from './cloud-configuration.js';
const KEY='agentmasonCloudUnlock';
function clean(value){
  if(typeof value?.accountId!=='string'||!value.accountId||
    typeof value.password!=='string'||Array.from(value.password).length<8||
    !value.selection||typeof value.selection!=='object')throw Error('Invalid cloud unlock');
  return {accountId:value.accountId,password:value.password,
    selection:Object.fromEntries(OPTIONAL_CATEGORIES.map(k=>[k,value.selection[k]===true]))};
}
export function createCloudUnlockStore(storage){
  if(!storage)return null;
  let ready;
  function trusted(){
    return ready??=(async()=>{
      await storage.setAccessLevel({accessLevel:'TRUSTED_CONTEXTS'});
    })();
  }
  async function clear(){await trusted();await storage.remove(KEY);}
  return {
    async read(){
      await trusted();
      const value=(await storage.get(KEY))[KEY];
      if(value===undefined)return null;
      try{return clean(value);}catch{await clear();return null;}
    },
    async save(value){await trusted();await storage.set({[KEY]:clean(value)});},
    clear
  };
}
