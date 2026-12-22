import assert from 'node:assert/strict';
import test from 'node:test';
import {strFromU8,unzipSync} from 'fflate';
import {workbookForOrders} from '../public/order-export.mjs';
const field='field-receipt';
const first={id:'order-000000010000',batchId:'batch-ABC',batchOpenedAt:'2026-12-22T15:07:51.123Z',batchNote:'=HYPERLINK("https://example.invalid")',machineModel:'Endura',machine:'A1',name:'墊片 & <油封>',internal:'00009',vendor:'00123',qty:2,unitCents:12530,eta:'2026-12-31',mr:'000042',po:'000852',received:false,custom:{[field]:'=1+1'}};
const second={...first,id:'order-000000020000',vendor:'00124',mr:'000043',qty:1,unitCents:601,received:true,custom:{[field]:'一\n二'}};
const third={...first,id:'order-000000030000',batchId:'batch-DEF',batchOpenedAt:'2026-12-23T03:09:42.000Z',batchNote:'其他批',vendor:'SINGLE',qty:1,unitCents:100};
const state={fields:[{id:field,label:'測試自訂'}],columnLayout:[{id:'vendor',label:'供應商代碼'},{id:field,label:'備查'},{id:'machineModel',label:'機型'}],orders:[first,second,third],orderNumbers:{'batch-ABC':2,'batch-DEF':3}};
function unzip(result){return Object.fromEntries(Object.entries(unzipSync(result.bytes)).map(([p,b])=>[p,strFromU8(b)]));}
const cells=(xml,row)=>xml.match(new RegExp('<row r="'+row+'">([^]*?)</row>'))?.[1].match(/<c\b[^]*?<\/c>/g)??[];
const str=/t="inlineStr"/;
test('actual workbook ZIP uses current labels, literal text cells and numeric money/quantity',()=>{
 const result=workbookForOrders(state,{scope:'batch',batchId:'batch-ABC'}), entries=unzip(result);
 assert.equal(result.rowCount,2);assert.match(result.filename,/\.xlsx$/);
 assert.ok(entries['[Content_Types].xml']);assert.match(entries['xl/workbook.xml'],/name="訂單明細".*name="批次小計"/);
 const detail=entries['xl/worksheets/sheet1.xml'], summary=entries['xl/worksheets/sheet2.xml'];
 const heading=cells(detail,1);assert.match(heading[0],/供應商代碼/u);assert.match(heading[1],/備查/u);
 const firstRow=cells(detail,2);assert.match(firstRow[0],str);assert.match(firstRow[0],/>00123</);
 assert.match(firstRow[1],/>=1\+1</);assert.match(firstRow[1],str);
 assert.match(detail,/&amp; &lt;油封&gt;/u);assert.match(detail,/>00009</);assert.match(detail,/>000042</);assert.match(detail,/>000852</);
 assert.match(detail,/>2026-12-31</);assert.match(detail,/>2026-12-22 23:07</);
 assert.match(detail,/<v>250\.60<\/v>/u);assert.match(detail,/<v>125\.30<\/v>/u);
 assert.match(detail,/<v>2<\/v>/u);assert.match(detail,/>未到料<.*>已到料</su);
 assert.doesNotMatch(detail+summary,/<f(?:\s|>)|TargetMode="External"/u);
 assert.match(summary,/<v>256\.61<\/v>/u);assert.match(summary,/=HYPERLINK\(/u);assert.match(detail,/一\n二/u);assert.match(detail,/>order-000000010000</u);assert.match(summary,/>batch-ABC</u);
 assert.doesNotMatch(detail,/SINGLE/u);
});
test('filtered contains only visible rows, exposes separate exported vs entire batch totals; all ignores active filter',()=>{
 const filters={query:'00123'};
 const filtered=workbookForOrders(state,{scope:'filtered',filters}), found=unzip(filtered);
 assert.equal(filtered.rowCount,1);
 assert.match(found['xl/worksheets/sheet2.xml'],/<v>250\.60<\/v>.*<v>256\.61<\/v>/);
 assert.doesNotMatch(found['xl/worksheets/sheet1.xml'],/00124|SINGLE/u);
 const all=workbookForOrders(state,{scope:'all',filters});
 assert.equal(all.rowCount,3);assert.match(unzip(all)['xl/worksheets/sheet1.xml'],/SINGLE/u);
 assert.throws(()=>workbookForOrders(state,{scope:'batch',batchId:'expired'}),/找不到/);
 assert.throws(()=>workbookForOrders(state,{scope:'filtered',filters:{query:'not found'}}),/沒有/);
 assert.throws(()=>workbookForOrders(state,{scope:'unknown'}),/範圍/);
});
test('hidden custom columns do not leak, visible column order and precise cent boundary retained',()=>{
 const s={...state,hiddenColumns:{orders:[field,'totalCents']}};
 const xml=unzip(workbookForOrders(s,{scope:'batch',batchId:'batch-ABC'}))['xl/worksheets/sheet1.xml'];
 assert.doesNotMatch(xml,/備查|=1\+1/u);assert.match(xml,/本列小計/u);assert.match(xml,/<v>250\.60<\/v>/u);
});

test('format tokens remain literal and values beyond Excel precision retain their original cents',()=>{
 const per={...first,qty:999999,unitCents:99999999,custom:{[field]:'_x0041_'}};
 const rows=Array.from({length:11},(_,i)=>({...per,id:'order-precise-'+i}));
 const total=11n*999999n*99999999n, sum=String(total), expected=sum.slice(0,-2)+'.'+sum.slice(-2);
 const entries=unzip(workbookForOrders({...state,orders:rows},{scope:'all'}));
 assert.match(entries['xl/worksheets/sheet1.xml'],/_x005F_x0041_/u);
 assert.ok(cells(entries['xl/worksheets/sheet2.xml'],2).at(-2).includes('>'+expected+'<'));
 assert.match(cells(entries['xl/worksheets/sheet2.xml'],2).at(-2),str);
});
