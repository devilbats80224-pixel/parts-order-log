import test from 'node:test';
import assert from 'node:assert/strict';
import {fresh,save,catalogImportMatches,catalogPath,catalogMachineLabels,catalogWorkbookList} from '../public/model.mjs';
import {catalogDefinitions,catalogMapping,findCatalogHeader,readCatalogRows,proposeCatalogRow} from '../public/catalog-import.mjs';
const insert=(s,rows,newFields=[])=>save(s,{type:'catalog-import',baseRevision:s.revision,rows,newFields});
test('flexible worksheet mapping respects current names, aliases, duplicate headings and leading zeros',()=>{
 const s=fresh();s.catalogFields=[{id:'c1',label:'料架'}];s.catalogLayout=[{id:'internal',label:'廠內編碼'}];
 const rows=[{line:1,cells:['備註']},{line:3,cells:['廠內編碼','物料名稱','廠商料號','料架','額外','廠商料號']},
  {line:4,cells:['00012','密封件','00026','A1','異動','']}];
 assert.equal(findCatalogHeader(rows,s),1);
 const map=catalogMapping(s,rows[1].cells);
 assert.deepEqual(map,{0:'internal',1:'name',3:'c1'});
 const defs=catalogDefinitions(s,[{key:'new:4',label:'額外'}]);
 const [p]=readCatalogRows(rows,1,{...map,2:'vendor',4:'new:4'},defs,6);
 assert.deepEqual(p.values,{internal:'00012',name:'密封件',vendor:'00026',c1:'A1','new:4':'異動'});
 assert.throws(()=>readCatalogRows(rows,1,{...map,2:'vendor',5:'vendor'},defs,6),/只可對應/);
 assert.throws(()=>readCatalogRows(rows,1,{1:'name'},defs,6),/至少/);
});
test('catalog atomic import: exact supplier offers, custom mapping, stable order IDs and approved multiple classifications',()=>{
 const s=fresh();
 save(s,{type:'create',rows:[{partId:'sample-a',qty:2}]});
 const original=structuredClone(s.orders),base=s.revision;
 const inputs=[
  {line:5,id:'sample-a',values:{vendor:'DEMO-P-101','new:5':'編號A'}},
  {line:6,values:{name:'另一供應商',machine:'X1、X2',machineModel:'Model Z',vendor:'00008',internal:'DEMO-T-101',price:'25.40'},
   classPaths:[['Model Z','X1','M1'],['Model Z','X2','M2']]}
 ];
 insert(s,inputs,[{key:'new:5',label:'附註'}]);
 assert.equal(s.revision,base+1);
 assert.deepEqual(s.orders,original);
 assert.equal(s.parts.find(p=>p.id==='sample-a').cents,12500);
 assert.equal(s.parts.find(p=>p.id==='sample-a').custom[s.catalogFields[0].id],'編號A');
 assert.equal(s.parts.at(-1).vendor,'00008');
 assert.equal(s.parts.at(-1).cents,2540);
 assert.deepEqual(catalogMachineLabels(s,s.parts.at(-1)),['X1','X2']);
 assert.deepEqual(s.parts.at(-1).classIds.map(id=>catalogPath(s,id).map(n=>n.label)),[['Model Z','X1','M1'],['Model Z','X2','M2']]);
 assert.deepEqual(catalogImportMatches(s,{internal:'DEMO-T-101'}).map(p=>p.vendor),['DEMO-P-101','00008']);
});
test('ambiguity, stale revision, empty overwrite, invalid mappings and late duplicate reject without partial writes',()=>{
 const s=fresh();
 insert(s,[{line:3,values:{name:'另一筆',machine:'X',vendor:'0001',internal:'DEMO-T-101',price:'1'}}]);
 const before=structuredClone(s);
 const row={line:4,values:{internal:'DEMO-T-101'},choice:'',included:true,invalid:[],classIds:null};
 assert.match(proposeCatalogRow(s,row,catalogDefinitions(s,[])).error,/明確選/);
 assert.throws(()=>insert(s,[{line:4,values:{internal:'DEMO-T-101',name:'新列',price:'1',machine:'X'}}]),/選擇要更新/);
 assert.throws(()=>insert(s,[{line:4,id:'sample-a',values:{vendor:'DEMO-P-101',name:'變更'}},
  {line:5,id:'sample-a',values:{vendor:'DEMO-P-101',name:'重複'}}]),/重複|多次/);
 assert.throws(()=>insert(s,[{line:4,id:'sample-a',values:{vendor:'DEMO-P-101',name:''}}]),/空白/);
 assert.throws(()=>save(s,{type:'catalog-import',baseRevision:s.revision-1,rows:[{line:1,id:'sample-a',values:{vendor:'DEMO-P-101',name:'過期'}}],newFields:[]}),/另一個人/);
 assert.throws(()=>insert(s,[{line:4,id:'sample-a',values:{vendor:'DEMO-P-101','new:5':'新值'},classPaths:[['Other','CH1']]}],[{key:'new:5',label:'新欄'}]),/同/);
 assert.deepEqual(s,before);
});

test('workbook machine names preserve embedded spaces, delimiters and literal quoted separators',()=>{
 assert.deepEqual(catalogWorkbookList('Tool A、"Tool B, Station 2"\nTool C'),['Tool A','Tool B, Station 2','Tool C']);
 assert.throws(()=>catalogWorkbookList('"Incomplete'),/未關閉/);
});
