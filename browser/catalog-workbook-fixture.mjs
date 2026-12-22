import {zipSync,strToU8} from 'fflate';
const sheetNs='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const relNs='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const esc=s=>s.replace(/[<>&]/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;'}[c]));
function row(i,values){
 return '<row r="'+i+'">'+values.map((v,j)=>{
  const ref=String.fromCharCode(65+j)+i;
  return typeof v==='object'?'<c r="'+ref+'" s="'+v.s+'"><v>'+v.v+'</v></c>':'<c r="'+ref+'" t="inlineStr"><is><t>'+esc(v)+'</t></is></c>';
 }).join('')+'</row>';
}
export function catalogWorkbookFixture(){
 const xmls={
 'xl/workbook.xml':'<workbook xmlns="'+sheetNs+'" xmlns:r="'+relNs+'"><sheets><sheet name="說明" sheetId="1" r:id="rId1"/><sheet name="庫存" sheetId="2" r:id="rId2"/><sheet name="只含料號" sheetId="3" r:id="rId3"/></sheets></workbook>',
 'xl/_rels/workbook.xml.rels':'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+[1,2,3].map(i=>'<Relationship Id="rId'+i+'" Type="'+relNs+'/worksheet" Target="worksheets/sheet'+i+'.xml"/>').join('')+'</Relationships>',
 'xl/styles.xml':'<styleSheet xmlns="'+sheetNs+'"><numFmts><numFmt numFmtId="165" formatCode="00000"/></numFmts><cellXfs><xf numFmtId="0"/><xf numFmtId="165"/><xf numFmtId="2"/></cellXfs></styleSheet>',
 'xl/worksheets/sheet1.xml':'<worksheet xmlns="'+sheetNs+'"><sheetData>'+row(1,['實驗標頭'])+'</sheetData></worksheet>',
 'xl/worksheets/sheet2.xml':'<worksheet xmlns="'+sheetNs+'"><sheetData>'+row(1,['庫存，欄名不是第一行'])+
   row(3,['物料編號','品名','供應商料號','設備型號','Tool ID','Module','價格','料架'])+
   row(4,['DEMO-T-101','另一家供應商',{s:1,v:12},'New Model','T1','Chamber A',{s:2,v:'25.40'},'架位A'])+
   row(5,['DEMO-T-101','','','','','',{s:2,v:'99.05'},'選明確對象'])+
   row(6,['','缺料號不能存','','','','','','不會儲存'])+row(7,['PART-NAME-ONLY','純品名料件'])+'</sheetData></worksheet>',
 'xl/worksheets/sheet3.xml':'<worksheet xmlns="'+sheetNs+'"><sheetData>'+row(1,['廠商料號'])+row(2,[{s:1,v:627}])+'</sheetData></worksheet>'
 };
 return Buffer.from(zipSync(Object.fromEntries(Object.entries(xmls).map(([key,v])=>[key,strToU8(v)]))));
}
