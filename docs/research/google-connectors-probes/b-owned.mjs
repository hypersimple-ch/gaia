import {join} from 'node:path';
process.env.PROBE_LIBRARY='1';
const {manifest,identity,mcp,evidence,storage,create}=await import('./probe.mjs');
const a=await identity(process.env.TOKEN_A||join(storage,'connectors-a.json'));
const b=await identity(process.env.TOKEN_B||join(storage,'connectors-b.json'));
if(a.sub===b.sub)throw Error('Distinct identities required');
if(manifest.files.some(f=>f.owner==='B'&&!f.deleted))throw Error('B fixtures exist: no blind recreation');
const folder=await create(b,'B dedicated folder','application/vnd.google-apps.folder');
const sheet=await create(b,'B sheet','application/vnd.google-apps.spreadsheet',folder);
const doc=await create(b,'B document','application/vnd.google-apps.document',folder);
for(const[service,name,args,editName,editArgs]of [
 ['sheets','get_spreadsheet',{spreadsheetId:sheet},'update_values',{spreadsheetId:sheet,range:'A1',values:[['B OWN SYNTHETIC EDIT']]}],
 ['docs','read_doc',{documentId:doc},'update_doc',{documentId:doc,requests:[{insertText:{location:{index:1},text:'B OWN SYNTHETIC EDIT\n'}}]}]
]){
 const own=await mcp(b,service,name,args,service+'-B-own-fixture-read');
 const foreign=await mcp(a,service,name,args,service+'-A-foreign-B-fixture-read');
 const edit=await mcp(b,service,editName,editArgs,service+'-B-own-fixture-write');
 const verify=edit.ok?await mcp(b,service,name,args,service+'-B-own-fixture-verify'):null;
 await evidence(service+'-B-owned-isolation-observation',{BReadAllowed:own.ok,AForeignReadDenied:!foreign.ok,BWriteAllowed:edit.ok,markerObserved:verify?JSON.stringify(verify.data).includes('B OWN SYNTHETIC EDIT'):null});
}
