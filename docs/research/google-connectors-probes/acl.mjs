import {join} from 'node:path';
process.env.PROBE_LIBRARY='1';
const {manifest,identity,mcp,evidence,request,secrets,save,storage}=await import('./probe.mjs');
const a=await identity(process.env.TOKEN_A||join(storage,'connectors-a.json'));
const b=await identity(process.env.TOKEN_B||join(storage,'connectors-b.json'));
if(a.sub===b.sub)throw Error('Two distinct identities required');
await evidence('two-account-identity-check',{distinct:true,scope:'identity + drive.file',note:'Two developer-owned test identities; no external client eligibility inferred'});
for(const label of ['sheet','document']){
 const f=manifest.files.find(f=>f.label===label&&!f.deleted&&f.owner===a.slot);if(!f)throw Error('Recorded owned fixture missing');
 const service=label==='sheet'?'sheets':'docs';const name=label==='sheet'?'get_spreadsheet':'read_doc';const args=label==='sheet'?{spreadsheetId:f.id,includeGridData:true}:{documentId:f.id};
 const before=await mcp(b,service,name,args,service+'-B-before-share');
 if(before.ok)throw Error('Unexpected B pre-share access; stop');
 const share=await request(a,`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(f.id)}/permissions?sendNotificationEmail=false&fields=id`,{method:'POST',body:{type:'user',role:'writer',emailAddress:b.email}});
 if(share.http!==200){await evidence(service+'-share-refused',{transport:'Drive REST ACL fixture infrastructure',...share});throw Error('Fixture share failed; no retry');}
 const permission={fileId:f.id,id:share.data.id,removed:false};secrets.add(permission.id);manifest.permissions.push(permission);await save();
 await evidence(service+'-share-fixture-only',{transport:'Drive REST ACL fixture infrastructure',http:share.http,notifications:false,success:true});
 const shared=await mcp(b,service,name,args,service+'-B-after-share');
 if(shared.ok){
  const editArgs=label==='sheet'?{spreadsheetId:f.id,range:'H1',values:[['B shared synthetic edit']]}:{documentId:f.id,requests:[{insertText:{location:{index:1},text:'B shared synthetic edit\n'}}]};
  const edit=await mcp(b,service,label==='sheet'?'update_values':'update_doc',editArgs,service+'-B-shared-edit');
  if(edit.ok){const observed=await mcp(a,service,name,args,service+'-A-observe-B-edit');await evidence(service+'-cross-account-shared-content',{readSuccess:observed.ok,markerPresent:JSON.stringify(observed.data).includes('B shared synthetic edit')});}
 }
 // Removal is planned fixture teardown, not a retry/repair of the prior operation.
 const remove=await request(a,`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(f.id)}/permissions/${encodeURIComponent(permission.id)}`,{method:'DELETE'});
 await evidence(service+'-remove-planned-fixture-share',{transport:'Drive REST ACL fixture infrastructure',http:remove.http,success:remove.http===204});
 if(remove.http!==204)throw Error('ACL removal failed; stop and report exact state');
 permission.removed=true;await save();
 const denied=await mcp(b,service,name,args,service+'-B-after-share-removal');
 await evidence(service+'-ACL-transition-observation',{beforeDenied:!before.ok,afterShareAllowed:shared.ok,afterRemovalDenied:!denied.ok});
 if(denied.ok)throw Error('B access persisted after removal; no retries');
 if(!shared.ok)throw Error('B sharing operation not accepted; planned ACL removal completed, stop');
}
