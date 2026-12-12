// Password-protected local configuration envelope. No network or storage access.
const FORMAT='agentmason.encrypted-configuration';
const VERSION=1;
const ITERATIONS=600000;
const enc=new TextEncoder(),dec=new TextDecoder('utf-8',{fatal:true});
const aad=enc.encode(FORMAT+':'+VERSION+':PBKDF2-SHA256:'+ITERATIONS+':AES-256-GCM');
const b64=bytes=>btoa(Array.from(bytes,b=>String.fromCharCode(b)).join(''));
function bytes(value){
  if(typeof value!=='string')throw Error('Invalid encrypted backup');
  try{return Uint8Array.from(atob(value),c=>c.charCodeAt(0));}
  catch{throw Error('Invalid encrypted backup');}
}
export function isEncryptedBackup(raw){return raw?.format===FORMAT;}
async function derive(password,salt){
  if(typeof password!=='string')throw Error('Password required');
  const material=await crypto.subtle.importKey('raw',enc.encode(password),'PBKDF2',false,['deriveKey']);
  return crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt,iterations:ITERATIONS},material,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
export async function encryptBackup(payload,password){
  if(typeof password!=='string'||Array.from(password).length<8)throw Error('Password must contain at least 8 characters');
  const salt=crypto.getRandomValues(new Uint8Array(16));
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const key=await derive(password,salt);
  const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad,tagLength:128},key,enc.encode(JSON.stringify(payload)));
  return {format:FORMAT,version:VERSION,kdf:'PBKDF2-SHA256',iterations:ITERATIONS,cipher:'AES-256-GCM',salt:b64(salt),iv:b64(iv),ciphertext:b64(new Uint8Array(ciphertext))};
}
export async function decryptBackup(raw,password){
  if(!isEncryptedBackup(raw)||raw.version!==VERSION||raw.kdf!=='PBKDF2-SHA256'||raw.iterations!==ITERATIONS||raw.cipher!=='AES-256-GCM')throw Error('Unsupported encrypted backup format');
  const salt=bytes(raw.salt),iv=bytes(raw.iv),ciphertext=bytes(raw.ciphertext);
  if(salt.length!==16||iv.length!==12||ciphertext.length<16)throw Error('Invalid encrypted backup');
  try{
    const key=await derive(password,salt);
    const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:aad,tagLength:128},key,ciphertext);
    return JSON.parse(dec.decode(plain));
  }catch{throw Error('Incorrect password or damaged encrypted backup');}
}
