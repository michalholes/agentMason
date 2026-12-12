// Local test manifest preparation. No OAuth calls, secrets, or changes to the
// installed extension. Never commit the generated owner-specific manifest.
import {createHash} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {DRIVE_SCOPE,DRIVE_ORIGIN} from '../drive-account.js';

const extensionIdPattern=/^[a-p]{32}$/;
const clientIdPattern=/^[0-9]+-[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/;

export function extensionIdFromPublicKey(key){
  if(typeof key!=='string'||!key||!/^[A-Za-z0-9+/]+={0,2}$/.test(key))
    throw Error('Invalid manifest public key');
  const bytes=Buffer.from(key,'base64');
  if(!bytes.length)throw Error('Invalid manifest public key');
  const hex=createHash('sha256').update(bytes).digest('hex').slice(0,32);
  return [...hex].map(n=>String.fromCharCode(97+parseInt(n,16))).join('');
}

export function prepareDriveTestManifest(manifest,config){
  if(manifest?.manifest_version!==3||!Array.isArray(manifest.permissions)||
    !Array.isArray(manifest.host_permissions)||!Array.isArray(manifest.optional_host_permissions))
    throw Error('Expected the AgentMason MV3 manifest');
  const {clientId,registeredExtensionId,installedExtensionId}=config||{};
  if(!clientIdPattern.test(clientId||''))throw Error('Invalid Chrome Extension OAuth client ID');
  if(!extensionIdPattern.test(registeredExtensionId||'')||!extensionIdPattern.test(installedExtensionId||''))
    throw Error('Both observed extension IDs are required');
  if(registeredExtensionId!==installedExtensionId)
    throw Error('OAuth registration and installed extension IDs do not match');
  if(manifest.key&&extensionIdFromPublicKey(manifest.key)!==installedExtensionId)
    throw Error('Existing manifest public key does not match the installed extension ID');
  if(manifest.oauth2&&(manifest.oauth2.client_id!==clientId||
    manifest.oauth2.scopes?.length!==1||manifest.oauth2.scopes[0]!==DRIVE_SCOPE))
    throw Error('Existing OAuth configuration differs; review manually');
  if(manifest.host_permissions.includes(DRIVE_ORIGIN))
    throw Error('Drive host access must remain optional for this test configuration');
  return {...structuredClone(manifest),
    permissions:[...new Set([...manifest.permissions,'identity'])],
    optional_host_permissions:[...new Set([...manifest.optional_host_permissions,DRIVE_ORIGIN])],
    oauth2:{client_id:clientId,scopes:[DRIVE_SCOPE]}};
}

async function main(){
  const [source,configuration,output,...extra]=process.argv.slice(2);
  if(!source||!configuration||!output||extra.length)throw Error('Usage: node scripts/prepare-drive-test-manifest.mjs SOURCE_MANIFEST PRIVATE_CONFIG NEW_OUTPUT');
  if(resolve(source)===resolve(output)||resolve(configuration)===resolve(output))
    throw Error('Output must be a new file, never an input file');
  const manifest=JSON.parse(await readFile(source,'utf8'));
  const config=JSON.parse(await readFile(configuration,'utf8'));
  const result=prepareDriveTestManifest(manifest,config);
  await writeFile(output,JSON.stringify(result,null,2)+'\n',{flag:'wx',mode:0o600});
  console.log('Local test manifest generated. Confirm identity in Chrome after reloading in the same directory.');
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  main().catch(error=>{console.error(error instanceof SyntaxError?'Invalid JSON input':error.message);process.exitCode=1;});
}
