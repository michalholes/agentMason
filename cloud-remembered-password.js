// Explicit opt-in local credential. Chrome extension storage.local is not an
// OS credential vault. Keep this key separate from every portable projection.
const KEY='agentmasonRememberedBackupPassword';
const valid=value=>typeof value?.accountId==='string'&&value.accountId.length>0&&
  typeof value.password==='string'&&Array.from(value.password).length>=8;

export function createRememberedPasswordStore(storage){
  if(!storage)return null;
  let ready;
  function trusted(){
    return ready??=(async()=>{
      await storage.setAccessLevel({accessLevel:'TRUSTED_CONTEXTS'});
    })();
  }
  async function clear(){await trusted();await storage.remove(KEY);}
  async function record(){
    await trusted();
    const value=(await storage.get(KEY))[KEY];
    if(value===undefined)return null;
    if(!valid(value)){await clear();return null;}
    return value;
  }
  async function read(accountId){
    const value=await record();
    return value&&value.accountId===accountId?value.password:null;
  }
  async function save(accountId,password){
    const value={accountId,password};
    if(!valid(value))throw Error('Confirmed account and recovery password required');
    await trusted();
    await storage.set({[KEY]:value});
  }
  // Called only after explicit account confirmation. Never expose a previous
  // account's credential to a newly confirmed account.
  async function confirmAccount(accountId){
    await trusted();
    const value=(await storage.get(KEY))[KEY];
    if(value!==undefined&&(!valid(value)||value.accountId!==accountId))await clear();
  }
  return {read,save,clear,confirmAccount,presence:async accountId=>{
    const value=await record();
    return {saved:!!value,matching:!!value&&value.accountId===accountId};
  },has:async accountId=>(await read(accountId))!==null};
}
