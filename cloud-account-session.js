// Confirmed account identity only; no OAuth token or recovery password.
// Session storage survives MV3 worker suspension, not browser restart.
const KEY='agentmasonConfirmedDriveAccount';
export function createCloudAccountSession(storage){
  if(!storage)return null;
  let ready;
  function trusted(){
    return ready??=(async()=>{
      await storage.setAccessLevel({accessLevel:'TRUSTED_CONTEXTS'});
    })();
  }
  return {
    async read(){
      await trusted();
      const id=(await storage.get(KEY))[KEY];
      return typeof id==='string'&&id?id:null;
    },
    async save(id){
      if(typeof id!=='string'||!id)throw Error('Confirmed account required');
      await trusted();await storage.set({[KEY]:id});
    },
    async clear(){await trusted();await storage.remove(KEY);}
  };
}
