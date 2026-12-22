import {strToU8,zipSync} from './vendor/fflate.mjs';
import {filterOrderBatches,formatOpenedAt,numberedOrderBatches,orderBatchReference,orderNumberLabel,orderReference,visibleLayout} from './model.mjs';

export const xlsxOrderMime='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const sheetNS='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const officeRel='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const packageRel='http://schemas.openxmlformats.org/package/2006/relationships';
const contentNS='http://schemas.openxmlformats.org/package/2006/content-types';
const declaration='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const escapeXml=value=>String(value??'').replace(/_x(?:[0-9a-f]{4})_/ig,t=>'_x005F_'+t.slice(1)).replace(/[^\u0009\u000A\u000D\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu,'\uFFFD')
 .replace(/[&<>"'\r]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;','\r':'&#13;'}[c]));
const textIds=new Set(['machineModel','machine','name','vendor','internal','eta','mr','po']);
const safeCents=value=>{
 if(!Number.isSafeInteger(value)||value<0)throw Error('有無法精確匯出的金額，請先核對訂單資料。');
 return value;
};
const money=value=>({cents:safeCents(value)});
function subtotal(rows){
 return rows.reduce((n,r)=>{
  if(!Number.isSafeInteger(r.qty)||r.qty<1)throw Error('有無法匯出的數量，請先核對訂單資料。');
  return safeCents(n+safeCents(r.qty*safeCents(r.unitCents)));
 },0);
}
function rowValue(o,id,lineCents){
 if(id==='unitCents')return money(o.unitCents);
 if(id==='totalCents')return money(lineCents);
 if(id==='qty')return o.qty;
 if(id==='received')return o.received===true?'已到料':'未到料';
 if(textIds.has(id))return String(o[id]??'');
 return String(o.custom?.[id]??'');
}
function column(index){
 let name='';
 for(let n=index+1;n>0;n=Math.floor((n-1)/26))name=String.fromCharCode(65+(n-1)%26)+name;
 return name;
}
function cell(ref,value,heading){
 // Every user-authored value is a literal inline string, never a formula,
 // hyperlink, or number inferred from a string such as 000123.
 if(typeof value==='number')return '<c r="'+ref+'"><v>'+value+'</v></c>';
 if(value&&typeof value==='object'){
  const cents=String(value.cents).padStart(3,'0'), decimal=cents.slice(0,-2)+'.'+cents.slice(-2);
  // Excel rounds numeric cells beyond 15 significant digits. Preserve
  // any exceptionally large aggregate in text rather than silently losing cents.
  if(cents.length<=15)return '<c r="'+ref+'" s="2"><v>'+decimal+'</v></c>';
  value=decimal;
 }
 return '<c r="'+ref+'" t="inlineStr"'+(heading?' s="1"':'')+'><is><t xml:space="preserve">'+escapeXml(value)+'</t></is></c>';
}
function sheet(rows){
 const ref='A1:'+column(rows[0].length-1)+rows.length;
 let consumed=0;
 const items=rows.map((row,i)=>{
  if(row.length!==rows[0].length)throw Error('無法整理這份訂單的欄位。');
  const n=i+1,cells=row.map((v,k)=>cell(column(k)+n,v,!i)).join('');
  if((consumed+=cells.length)>18_000_000)throw Error('匯出資料太大，請用篩選條件或分批匯出。');
  return '<row r="'+n+'">'+cells+'</row>';
 }).join('');
 return declaration+'<worksheet xmlns="'+sheetNS+'"><dimension ref="'+ref+'"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetData>'+items+'</sheetData><autoFilter ref="'+ref+'"/></worksheet>';
}
const styles=declaration+'<styleSheet xmlns="'+sheetNS+'"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>'+
 '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'+
 '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'+
 '<cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs>'+
 '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
const relation=(id,kind,target)=>'<Relationship Id="rId'+id+'" Type="'+officeRel+'/'+kind+'" Target="'+target+'"/>';
const relations=parts=>declaration+'<Relationships xmlns="'+packageRel+'">'+parts.join('')+'</Relationships>';
const override=(name,type)=>'<Override PartName="/xl/'+name+'" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.'+type+'+xml"/>';
const contentTypes=declaration+'<Types xmlns="'+contentNS+'"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'+
 override('workbook.xml','sheet.main')+override('styles.xml','styles')+override('worksheets/sheet1.xml','worksheet')+override('worksheets/sheet2.xml','worksheet')+'</Types>';
const workbook=declaration+'<workbook xmlns="'+sheetNS+'" xmlns:r="'+officeRel+'"><bookViews><workbookView/></bookViews><sheets><sheet name="訂單明細" sheetId="1" r:id="rId1"/><sheet name="批次小計" sheetId="2" r:id="rId2"/></sheets></workbook>';

export function workbookForOrders(state,{scope='all',filters={},batchId}={}){
 if(!['all','filtered','batch'].includes(scope))throw Error('找不到這個匯出範圍。');
 if(scope==='batch'&&(typeof batchId!=='string'||!batchId))throw Error('找不到指定的訂單批次。');
 let groups=scope==='filtered'?filterOrderBatches(state,filters):numberedOrderBatches(state).reverse();
 if(scope==='batch'){
  groups=groups.filter(g=>g.id===batchId);
  if(!groups.length)throw Error('找不到指定的訂單批次。');
 }
 if(!groups.length)throw Error('這個範圍沒有可匯出的訂單。');
 const columns=visibleLayout(state,'orders');
 const hasTotal=columns.some(c=>c.id==='totalCents');
 const detail=[[...columns.map(c=>c.label),...(hasTotal?[]:['本列小計']),'訂單','批次代碼','訂單列代碼','開單時間（台灣）','批次備註','批次 ID','訂單列 ID']];
 const summary=[['訂單','批次代碼','開單時間（台灣）','批次備註','匯出列數','批次總列數','匯出列小計','整批小計','批次 ID']];
 for(const g of groups){
  const rows=scope==='filtered'?g.visibleRows:g.rows;
  if(detail.length+rows.length>25_001||columns.length+9>100)throw Error('匯出資料太大，請用篩選條件或分批匯出。');
  const number=orderNumberLabel(g.number), ref=orderBatchReference(g.id), opened=formatOpenedAt(g.openedAt);
  const exportedCents=subtotal(rows), allCents=safeCents(g.totalCents);
  summary.push([number,ref,opened,g.note,rows.length,g.rows.length,money(exportedCents),money(allCents),g.id]);
  for(const row of rows){
   const lineCents=safeCents(row.qty*row.unitCents);
   detail.push([...columns.map(c=>rowValue(row,c.id,lineCents)),...(hasTotal?[]:[money(lineCents)]),number,ref,orderReference(row),opened,g.note,g.id,row.id]);
  }
 }
 const bytes=zipSync(Object.fromEntries(Object.entries({
  '[Content_Types].xml':contentTypes,'_rels/.rels':relations([relation(1,'officeDocument','xl/workbook.xml')]),
  'xl/workbook.xml':workbook,'xl/_rels/workbook.xml.rels':relations([relation(1,'worksheet','worksheets/sheet1.xml'),relation(2,'worksheet','worksheets/sheet2.xml'),relation(3,'styles','styles.xml')]),
  'xl/styles.xml':styles,'xl/worksheets/sheet1.xml':sheet(detail),'xl/worksheets/sheet2.xml':sheet(summary)
 }).map(([p,x])=>[p,strToU8(x)])),{level:3});
 const filename=scope==='batch'?'訂單-第'+groups[0].number+'單.xlsx':scope==='filtered'?'訂單-篩選結果.xlsx':'訂單-全部.xlsx';
 return {bytes,filename,rowCount:detail.length-1};
}
