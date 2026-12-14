// Confirmed account identity only; no OAuth token or recovery password.
// Session storage survives MV3 worker suspension, not browser restart.
// A non-secret cleanup marker blocks restoration of both account and unlock.
// If session writes fail, use trusted local storage as a fallback marker.
const KEY='agentmasonConfirmedDriveAccount';
const CLEANUP='agentmasonDriveCleanupPending';
export function createCloudAccountSession(storage,fallback=null){
  if(!storage)return null;
  function access(area){
    if(!area)return null;
    let ready;
    return async()=>{
      if(!ready)ready=Promise.resolve().then(()=>area.setAccessLevel({accessLevel:'TRUSTED_CONTEXTS'})).catch(error=>{ready=null;throw error;});
      await ready;
      return area;
    };
  }
  const session=access(storage),local=access(fallback);
  const stores=[session,local].filter(Boolean);
  async function marked(getArea){
    const area=await getArea();
    return (await area.get(CLEANUP))[CLEANUP]===true;
  }
  return {
    async read(){
      const area=await session();
      const id=(await area.get(KEY))[KEY];
      return typeof id==='string'&&id?id:null;
    },
    async save(id){
      if(typeof id!=='string'||!id)throw Error('Confirmed account required');
      const area=await session();await area.set({[KEY]:id});
    },
    async clear(){const area=await session();await area.remove(KEY);},
    async markCleanup(){
      for(const getArea of stores){
        try{const area=await getArea();await area.set({[CLEANUP]:true});return;}
        catch{/* Try the other already authorized storage area. */}
      }
      throw Error('Drive cleanup marker storage unavailable');
    },
    async pendingCleanup(){
      const outcomes=await Promise.allSettled(stores.map(marked));
      if(outcomes.some(x=>x.status==='fulfilled'&&x.value))return true;
      if(outcomes.some(x=>x.status==='rejected'))throw Error('Drive cleanup marker storage unavailable');
      return false;
    },
    async clearCleanup(){
      const outcomes=await Promise.allSettled(stores.map(async getArea=>{
        if(await marked(getArea)){const area=await getArea();await area.remove(CLEANUP);}
      }));
      if(outcomes.some(x=>x.status==='rejected'))throw Error('Drive cleanup marker removal failed');
    }
  };
}
