import {join} from 'node:path';
process.env.PROBE_LIBRARY='1';
const {manifest,identity,mcp,evidence,storage}=await import('./probe.mjs');
const a=await identity(process.env.TOKEN_A||join(storage,'connectors-a.json'));
const fixture=manifest.files.find(f=>f.label==='sheet'&&!f.deleted&&f.owner===a.slot);
if(!fixture)throw Error('Owned recorded fixture unavailable');
const paths=[];
function walk(v,path='$'){if(typeof v==='string'){try{walk(JSON.parse(v),path+'.parsedText');}catch{}return;}if(!v||typeof v!=='object')return;for(const[k,x]of Object.entries(v)){if(/revision|writeControl|version/i.test(k))paths.push(path+'.'+k);walk(x,path+'.'+k);}}
const fields=await mcp(a,'sheets','get_spreadsheet',{spreadsheetId:fixture.id,fields:['revisionId']},'sheets-explicit-revision-only-field');
walk(fields.data);await evidence('sheets-explicit-version-fields-observation',{versionPaths:paths.slice(),success:fields.ok});
