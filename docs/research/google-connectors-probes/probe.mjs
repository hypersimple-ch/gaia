import {createRequire} from 'node:module';
import {readFile,writeFile,mkdir,appendFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {homedir} from 'node:os';
import {createHash} from 'node:crypto';
process.umask(0o077);
const root='/tmp/hyperdesk-google-live-probes';
await mkdir(root,{recursive:true,mode:0o700});
const require=createRequire('/home/daap/Codes/hypersimple/hyperdesk/hyperdesk-auth-qualification/prototypes/auth-qualification/package.json');
const {OAuth2Client}=require('google-auth-library');
const storage=join(homedir(),'.local/share/hyperdesk-qualification');
const permitted=new Set(['connectors-a.json','connectors-b.json'].map(p=>join(storage,p)));
const clientConfig=JSON.parse(await readFile(join(storage,'google-tools.json'),'utf8')).web;
const manifestPath=join(root,'private-manifest.json');
let manifest; try{manifest=JSON.parse(await readFile(manifestPath,'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;manifest={run:new Date().toISOString(),files:[],permissions:[]};}
const save=()=>writeFile(manifestPath,JSON.stringify(manifest,null,2),{mode:0o600});
const secrets=new Set(manifest.files.map(x=>x.id));
const identities=new Map();
function sanitize(v){
 if(typeof v==='string'){for(const secret of secrets)if(secret)v=v.split(secret).join('[redacted]');return v.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi,'[account]').replace(/Bearer\s+\S+/gi,'Bearer [redacted]').replace(/revision ID '[^']*'/gi,"revision ID '[redacted]'");}
 if(Array.isArray(v))return v.map(sanitize);
 if(v&&typeof v==='object')return Object.fromEntries(Object.entries(v).map(([k,val])=>[k,/token|revisionId|client.?id|secret|^sub$|^id$/i.test(k)?'[redacted]':sanitize(val)]));
 return v;
}
async function evidence(step,result){const event=sanitize({time:new Date().toISOString(),step,...result});await appendFile(join(root,'evidence.jsonl'),JSON.stringify(event)+'\n',{mode:0o600});console.log(JSON.stringify(event));}
async function identity(path){path=resolve(path);if(!permitted.has(path))throw Error('Unauthorized token path');const r=JSON.parse(await readFile(path,'utf8'));if(r.clientId!==clientConfig.client_id)throw Error('OAuth client mismatch');if(r.scopes.some(s=>!['openid','email','profile','https://www.googleapis.com/auth/drive.file','https://www.googleapis.com/auth/userinfo.email','https://www.googleapis.com/auth/userinfo.profile'].includes(s)))throw Error('Unexpected scope');for(const val of [r.email,r.sub,r.clientId,...Object.values(r.tokens)])if(typeof val==='string')secrets.add(val);const auth=new OAuth2Client(clientConfig.client_id,clientConfig.client_secret,'http://localhost:4321/tools/callback/google');auth.setCredentials(r.tokens);const access=(await auth.getAccessToken()).token;secrets.add(access);const result={slot:r.slot,email:r.email,sub:r.sub,access};identities.set(r.slot,result);return result;}
async function request(who,url,{method='GET',body}={}){if(!url.startsWith('https://www.googleapis.com/drive/v3/')&&!/^https:\/\/(sheetsmcp|docsmcp)\.googleapis\.com\/mcp\/v1$/.test(url))throw Error('Endpoint outside authorized fixture/MCP surfaces');const res=await fetch(url,{method,headers:{Authorization:`Bearer ${who.access}`,'content-type':'application/json',accept:'application/json, text/event-stream'},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(40000)});const text=await res.text();let data;try{data=JSON.parse(text);}catch{const events=text.split('\n').filter(x=>x.startsWith('data: '));try{data=JSON.parse(events.at(-1)?.slice(6));}catch{data={unparsed:text.slice(0,1000)};}}return {http:res.status,data};}
async function mcp(who,service,name,args,step=name){const response=await request(who,`https://${service}mcp.googleapis.com/mcp/v1`,{method:'POST',body:{jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}}});await writeFile(join(root,`private-${step}.json`),JSON.stringify(response,null,2),{mode:0o600});const fail=response.http>=400||response.data.error||response.data.result?.isError;await evidence(step,{transport:'official-'+service+'-MCP',http:response.http,success:!fail,...(fail?{response:response.data}:{resultKeys:Object.keys(response.data.result||{})})});return {...response,ok:!fail};}
async function create(who,label,mime,parent){const response=await request(who,'https://www.googleapis.com/drive/v3/files?fields=id,mimeType,parents',{method:'POST',body:{name:`Hyperdesk issue24 synthetic ${label}`,mimeType:mime,...(parent?{parents:[parent]}:{})}});if(response.http!==200) {await evidence('fixture-create-'+label,{transport:'Drive REST fixture infrastructure',...response});throw Error('Fixture creation refused; no retry');}const file={id:response.data.id,label,owner:who.slot,mime};manifest.files.push(file);secrets.add(file.id);await save();await evidence('fixture-create-'+label,{transport:'Drive REST fixture infrastructure',http:response.http,success:true});return file.id;}
async function cleanup(){for(const file of [...manifest.files].reverse()){if(file.deleted)continue;const who=identities.get(file.owner);if(!who){await evidence('cleanup-'+file.label,{success:false,reason:'Owner token unavailable'});continue;}const r=await request(who,`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(file.id)}`,{method:'DELETE'});await evidence('cleanup-'+file.label,{transport:'Drive REST fixture infrastructure',http:r.http,success:r.http===204});if(r.http!==204)break;file.deleted=true;await save();}}
if(process.env.PROBE_LIBRARY!=='1'){
const a=await identity(process.env.TOKEN_A||join(storage,'connectors-a.json'));
let b;if(process.env.TOKEN_B)b=await identity(process.env.TOKEN_B);
await evidence('identity-check',{slots:[a.slot,...(b?[b.slot]:[])],distinct:b?a.sub!==b.sub:null,scopes:'identity + drive.file only'});
if(b&&a.sub===b.sub)throw Error('Accounts must differ');
if(process.argv.includes('--cleanup')){await cleanup();process.exit(0);}
if(manifest.files.some(f=>!f.deleted))throw Error('Existing fixtures: do not rerun creation; reconcile first');
for(const service of ['sheets','docs']){const r=await request(a,`https://${service}mcp.googleapis.com/mcp/v1`,{method:'POST',body:{jsonrpc:'2.0',id:1,method:'tools/list'}});await writeFile(join(root,`${service}-authenticated-schema.json`),JSON.stringify(r.data),{mode:0o600});await evidence(service+'-authenticated-schema',{http:r.http,sha256:createHash('sha256').update(JSON.stringify(r.data)).digest('hex'),tools:r.data.result?.tools?.map(t=>t.name),...(r.data.error?{error:r.data.error}:{})});if(r.http!==200||r.data.error)throw Error('Authenticated schema discovery failed');}
const folder=await create(a,'dedicated folder','application/vnd.google-apps.folder');
const sheet=await create(a,'sheet','application/vnd.google-apps.spreadsheet',folder);
const doc=await create(a,'document','application/vnd.google-apps.document',folder);
const sheetRead=await mcp(a,'sheets','get_spreadsheet',{spreadsheetId:sheet,includeGridData:true},'sheets-initial-read');
const docRead=await mcp(a,'docs','read_doc',{documentId:doc},'docs-initial-read');
if(!sheetRead.ok)await mcp(a,'sheets','get_values',{spreadsheetId:sheet,range:'A1:B2'},'sheets-alternative-authorized-read');
if(!docRead.ok)await mcp(a,'docs','update_doc',{documentId:doc,requests:[{insertText:{location:{index:1},text:'Synthetic alternate authorized operation\n'}}]},'docs-alternative-authorized-write');
if(b){for(const [service,name,args] of [['sheets','get_spreadsheet',{spreadsheetId:sheet}],['docs','read_doc',{documentId:doc}]])await mcp(b,service,name,args,service+'-B-before-share');}
await evidence('initial-probes-complete',{sheetsUsable:sheetRead.ok,docsUsable:docRead.ok,fixturesRetainedForContinuation:true});
}
export {root,manifest,secrets,save,evidence,identity,request,mcp,cleanup,storage,create};
