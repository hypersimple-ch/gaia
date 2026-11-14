import {join} from 'node:path';
process.env.PROBE_LIBRARY='1';
const {manifest,identity,mcp,evidence,request,storage}=await import('./probe.mjs');
const a=await identity(process.env.TOKEN_A||join(storage,'connectors-a.json'));
const file=manifest.files.find(f=>f.label==='document'&&!f.deleted&&f.owner===a.slot);
if(!file)throw Error('No owned recorded document fixture');
function expanded(value){if(typeof value==='string'){try{return expanded(JSON.parse(value));}catch{return value;}}if(Array.isArray(value))return value.map(expanded);if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,expanded(v)]));return value;}
function find(value,key,path='$'){if(!value||typeof value!=='object')return null;for(const [k,v]of Object.entries(value)){if(k===key&&typeof v==='string')return {value:v,path:path+'.'+k};const child=find(v,key,path+'.'+k);if(child)return child;}return null;}
const args={documentId:file.id};
const first=await mcp(a,'docs','read_doc',args,'docs-cas-initial-read');
if(!first.ok)throw Error('MCP document unavailable: no follow-on writes');
const revision=find(expanded(first.data),'revisionId');
await evidence('docs-initial-revision-provenance',{present:!!revision,path:revision?.path,source:'actual official read_doc result; not Drive metadata'});
if(revision){
 const concurrent=await mcp(a,'docs','update_doc',{...args,requests:[{insertText:{location:{index:1},text:'Concurrent synthetic edit\n'}}]},'docs-concurrent-edit');
 if(!concurrent.ok)throw Error('Concurrent edit failed; stopped');
 const stale=await mcp(a,'docs','update_doc',{...args,writeControl:{requiredRevisionId:revision.value},requests:[{insertText:{location:{index:1},text:'STALE MUST NOT APPEAR\n'}}]},'docs-stale-rejection');
 if(stale.ok)throw Error('Stale revision was accepted: stop without repair');
 const fresh=await mcp(a,'docs','read_doc',args,'docs-current-revision-read');
 if(!fresh.ok)throw Error('Fresh read failed');
 const current=find(expanded(fresh.data),'revisionId');
 if(!current)throw Error('Current revision not returned');
 const accepted=await mcp(a,'docs','update_doc',{...args,writeControl:{requiredRevisionId:current.value},requests:[{insertText:{location:{index:1},text:'Current guarded synthetic edit\n'}}]},'docs-current-token-acceptance');
 if(!accepted.ok)throw Error('Current revision rejected; stop');
 const verified=await mcp(a,'docs','read_doc',args,'docs-guarded-edit-verify');
 const content=JSON.stringify(verified.data);
 await evidence('docs-cas-content-observation',{currentMarkerPresent:content.includes('Current guarded synthetic edit'),staleMarkerAbsent:!content.includes('STALE MUST NOT APPEAR'),revisionChanged:revision.value!==current.value});
}
const marker='HYPERDESK_DELIBERATE_RESPONSE_LOSS_20261114';
// This is a deliberate local result loss AFTER an actual successful Google result,
// not a real Google timeout or transport-failure injection. Never resend this write.
let received=await request(a,'https://docsmcp.googleapis.com/mcp/v1',{method:'POST',body:{jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'update_doc',arguments:{...args,requests:[{insertText:{location:{index:1},text:marker+'\n'}}]}}}});
if(received.http>=400||received.data.error||received.data.result?.isError){await evidence('docs-loss-write-refused',{http:received.http,response:received.data});throw Error('No loss simulation on refused write');}
received=undefined;
await evidence('docs-deliberate-response-loss',{outcome:'client deliberately discarded actual successful result; no retry',realGoogleTimeout:false});
const reconciled=await mcp(a,'docs','read_doc',args,'docs-lost-response-reconcile-read');
await evidence('docs-lost-response-reconciliation',{readSuccess:reconciled.ok,markerPresent:JSON.stringify(reconciled.data).includes(marker),mutationAttempts:1,reconciliation:'read known fixture only; no resend, no compensation'});
