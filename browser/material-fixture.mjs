import { zipSync, strToU8 } from 'fflate';
const xml='<?xml version="1.0" encoding="UTF-8"?>';
const sheetNs='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const escape=s=>s.replace(/[<>&]/g,x=>({'<':'&lt;','>':'&gt;','&':'&amp;'}[x]));
function cell(ref,v){
 return typeof v==='object'?'<c r="'+ref+'" t="str"><f>'+escape(v.formula)+'</f><v>'+escape(v.cached)+'</v></c>':
  '<c r="'+ref+'" t="inlineStr"><is><t>'+escape(v)+'</t></is></c>';
}
function row(line,cells){
 return '<row r="'+line+'">'+cells.map((v,i)=>cell(String.fromCharCode(65+i)+line,v)).join('')+'</row>';
}
export function workbookFixture(){
 const workbook=xml+'<workbook xmlns="'+sheetNs+'" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>'+
 '<sheet name="說明" sheetId="1" r:id="rId1"/><sheet name="領料" sheetId="2" r:id="rId2"/></sheets></workbook>';
 const rels=xml+'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+[1,2].map(i=>'<Relationship Id="rId'+i+'" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet'+i+'.xml"/>').join('')+'</Relationships>';
 const sheet=c=>xml+'<worksheet xmlns="'+sheetNs+'"><sheetData>'+c+'</sheetData></worksheet>';
 const texts={
  'xl/workbook.xml':workbook,'xl/_rels/workbook.xml.rels':rels,'xl/worksheets/sheet1.xml':sheet(row(1,['這是說明'])),
  'xl/worksheets/sheet2.xml':sheet(row(1,['領料單'])+row(3,['台積料號','品名','MR單號','PO','領料人','安排日期'])+
   row(4,['DEMO-T-101','Excel 的品名只用來對照','000012','PO-NEW','<em>僅文字</em>','2027-01-10'])+
   row(5,['DEMO-P-102','不是用來覆蓋品名','MR-WILL-SKIP','PO-CONFLICT','不匯入','2027-01-09'])+
   row(6,['DEMO-T-103','公式列',{formula:'"DO-NOT-EXECUTE"',cached:'MR-NOT-IMPORTED'},'PO-FORMULA-SAFE','公式只略過','2027-01-13'])+
   row(7,['UNKNOWN','找不到','MR-WILL-NOT-CREATE','PO-WILL-NOT-CREATE','不匯入','2027-01-15']))
 };
 return Buffer.from(zipSync(Object.fromEntries(Object.entries(texts).map(([k,v])=>[k,strToU8(v)]))));
}
