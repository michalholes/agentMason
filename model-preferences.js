// Device-local advice only. Never read or write ChatGPT state.
export const MODEL_PREFERENCES_KEY='dashboardModelPreferences';
export const SUGGESTED_ROLES=['A01','A02','A03','A04','A05','A06'];
export const MODEL_CHOICES=['Luna','Terra','Sol','Astra','Instant'];
export const REASONING_CHOICES=['Light','Medium','High','Extra High','Max','Ultra','Pro'];
const clean=v=>typeof v==='string'?v.trim():'';
export const normalizeRole=v=>clean(v).toUpperCase();
export function normalizePreferences(raw){
  const entries=new Map();
  if(Array.isArray(raw))for(const item of raw){
    const role=normalizeRole(item?.role),model=clean(item?.model),reasoning=clean(item?.reasoning);
    if(role&& (model||reasoning))entries.set(role,{role,model,reasoning});
  }
  return [...entries.values()].sort((a,b)=>a.role.localeCompare(b.role));
}
export function updatePreference(raw,input){
  const role=normalizeRole(input?.role),model=clean(input?.model),reasoning=clean(input?.reasoning);
  if(!role)throw Error('ROLE_REQUIRED');
  const next=normalizePreferences(raw).filter(item=>item.role!==role);
  if(model||reasoning)next.push({role,model,reasoning});
  return normalizePreferences(next);
}
export function rolePreference(raw,role){
  const key=normalizeRole(role);
  return normalizePreferences(raw).find(item=>item.role===key)||{role:key,model:'',reasoning:''};
}
