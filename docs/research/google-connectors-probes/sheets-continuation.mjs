import {join} from 'node:path';
process.env.PROBE_LIBRARY='1';
const {manifest,identity,mcp,evidence,storage}=await import('./probe.mjs');
const a=await identity(process.env.TOKEN_A||join(storage,'connectors-a.json'));
const fixture=manifest.files.find(f=>f.label==='sheet'&&!f.deleted&&f.owner===a.slot);
if(!fixture)throw Error('No owned recorded spreadsheet fixture');
function expanded(v){if(typeof v==='string'){try{return expanded(JSON.parse(v));}catch{return v;}}if(Array.isArray(v))return v.map(expanded);if(v&&typeof v==='object')return Object.fromEntries(Object.entries(v).map(([k,x])=>[k,expanded(x)]));return v;}
function find(v,key,path='$'){if(!v||typeof v!=='object')return null;for(const[k,x]of Object.entries(v)){if(k===key)return {value:x,path:path+'.'+k};const nested=find(x,key,path+'.'+k);if(nested)return nested;}return null;}
const args={spreadsheetId:fixture.id};
const first=await mcp(a,'sheets','get_spreadsheet',{...args,includeGridData:true},'sheets-functional-initial-read');
if(!first.ok)throw Error('MCP spreadsheet unavailable; no follow-on writes');
const decoded=expanded(first.data);const sheet=find(decoded,'sheetId');
if(!sheet||typeof sheet.value!=='number')throw Error('Cannot obtain real sheetId from MCP; no guessed target');
const revision=find(decoded,'revisionId');
await evidence('sheets-initial-revision-provenance',{present:!!revision,path:revision?.path,source:'actual official get_spreadsheet result; no Drive version substitution'});
const sid=sheet.value;
const cell=v=>({userEnteredValue:typeof v==='number'?{numberValue:v}:v.startsWith('=')?{formulaValue:v}:{stringValue:v}});
const rows=[['Category','Amount','Total'],['alpha',3,'=SUM(B2:B4)'],['beta',4],['alpha',5]].map(r=>({values:r.map(cell)}));
const source=(startColumnIndex,endColumnIndex)=>({sheetId:sid,startRowIndex:0,endRowIndex:4,startColumnIndex,endColumnIndex});
const chart={
  chartId:301,
  spec:{title:'Synthetic category amounts',basicChart:{
    chartType:'COLUMN',legendPosition:'BOTTOM_LEGEND',headerCount:1,
    axis:[{position:'BOTTOM_AXIS',title:'Category'},{position:'LEFT_AXIS',title:'Amount'}],
    domains:[{domain:{sourceRange:{sources:[source(0,1)]}}}],
    series:[{series:{sourceRange:{sources:[source(1,2)]}},targetAxis:'LEFT_AXIS'}]
  }},
  position:{overlayPosition:{anchorCell:{sheetId:sid,rowIndex:7,columnIndex:0}}}
};
const pivotTable={
  source:source(0,2),
  rows:[{sourceColumnOffset:0,showTotals:true,sortOrder:'ASCENDING'}],
  values:[{sourceColumnOffset:1,summarizeFunction:'SUM'}],valueLayout:'HORIZONTAL'
};
const setup=[
  {updateCells:{range:{...source(0,3)},rows,fields:'userEnteredValue'}},
  {repeatCell:{range:{sheetId:sid,startRowIndex:0,endRowIndex:1,startColumnIndex:0,endColumnIndex:3},cell:{userEnteredFormat:{backgroundColor:{red:0.2,green:0.4,blue:0.8},textFormat:{bold:true}}},fields:'userEnteredFormat'}},
  {addChart:{chart}},
  {updateCells:{start:{sheetId:sid,rowIndex:0,columnIndex:4},rows:[{values:[{pivotTable}]}],fields:'pivotTable'}}
];
const setupResult=await mcp(a,'sheets','update_spreadsheet',{...args,requests:setup},'sheets-formula-chart-pivot-format-setup');
if(!setupResult.ok)throw Error('Synthetic feature setup failed; stop, no compensation');
const before=await mcp(a,'sheets','get_spreadsheet',{...args,includeGridData:true},'sheets-preservation-baseline');
const valuesBefore=await mcp(a,'sheets','get_values',{...args,range:'A1:F5'},'sheets-values-before-recalc');
if(!before.ok||!valuesBefore.ok)throw Error('Baseline read failed');
const edit=await mcp(a,'sheets','update_spreadsheet',{...args,requests:[{updateCells:{range:{sheetId:sid,startRowIndex:1,endRowIndex:2,startColumnIndex:1,endColumnIndex:2},rows:[{values:[cell(7)]}],fields:'userEnteredValue'}}]},'sheets-edit-trigger-recalc');
if(!edit.ok)throw Error('Synthetic value edit failed; stop');
const after=await mcp(a,'sheets','get_spreadsheet',{...args,includeGridData:true},'sheets-preservation-after-edit');
const valuesAfter=await mcp(a,'sheets','get_values',{...args,range:'A1:F5'},'sheets-values-after-recalc');
const d0=expanded(before.data),d1=expanded(after.data),v0=expanded(valuesBefore.data),v1=expanded(valuesAfter.data);
const stable=key=>{const left=find(d0,key),right=find(d1,key);return !!left&&!!right&&JSON.stringify(left.value)===JSON.stringify(right.value);};
await evidence('sheets-functional-observations',{formulaPreserved:stable('formulaValue'),chartDefinitionPreserved:stable('charts'),pivotDefinitionPreserved:stable('pivotTable'),headerFormatPreserved:stable('userEnteredFormat'),beforeValues:v0,afterValues:v1,expectedFormulaBefore:12,expectedFormulaAfter:16,note:'MCP result values retained sanitized for independent inspection; no REST Sheets proof'});
if(revision&&typeof revision.value==='string'){
 const stale=await mcp(a,'sheets','update_spreadsheet',{...args,writeControl:{requiredRevisionId:revision.value},requests:[{updateCells:{start:{sheetId:sid,rowIndex:5,columnIndex:0},rows:[{values:[cell('STALE MUST NOT APPEAR')]}],fields:'userEnteredValue'}}]},'sheets-stale-token-rejection');
 if(stale.ok)throw Error('Stale token accepted; stop');
 const fresh=find(d1,'revisionId');
 if(fresh&&typeof fresh.value==='string')await mcp(a,'sheets','update_spreadsheet',{...args,writeControl:{requiredRevisionId:fresh.value},requests:[{updateCells:{start:{sheetId:sid,rowIndex:5,columnIndex:0},rows:[{values:[cell('CURRENT GUARDED EDIT')]}],fields:'userEnteredValue'}}]},'sheets-current-token-acceptance');
}
