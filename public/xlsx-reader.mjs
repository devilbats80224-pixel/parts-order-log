import {unzipSync} from './vendor/fflate.mjs';

const MiB=1024*1024;
const warning='這份 Excel 的格式或大小超出可讀範圍。請另存為 .xlsx 或把資料拆成較小的檔案。';
const direct=(n,x)=>Array.from(n?.children??[]).filter(c=>c.localName===x);
const child=(n,x)=>direct(n,x)[0];
const pathOK=x=>/^xl\/(?:workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/[A-Za-z0-9_.-]+\.xml)$/.test(x);
const utf8=new TextDecoder('utf-8',{fatal:true});
const badCell=Object.freeze({ignored:true});
function documentOf(entries,path){
 const bytes=entries[path];
 if(!bytes)throw Error(warning);
 const text=utf8.decode(bytes);
 if(/<!DOCTYPE|<!ENTITY/i.test(text))throw Error(warning);
 const doc=new DOMParser().parseFromString(text,'application/xml');
 if(doc.getElementsByTagNameNS('*','parsererror').length)throw Error(warning);
 return doc.documentElement;
}
function rich(n){
 return Array.from(n?.children??[]).flatMap(c=>c.localName==='t'?[c.textContent]:c.localName==='r'?direct(c,'t').map(t=>t.textContent):[]).join('');
}
function position(ref){
 if(!/^[A-Z]{1,3}[1-9][0-9]{0,6}$/.test(ref??''))throw Error(warning);
 let col=0;
 for(const c of ref.match(/^[A-Z]+/)[0])col=26*col+c.charCodeAt(0)-64;
 return {col:col-1,row:Number(ref.match(/[0-9]+$/)[0])};
}
function value(c,strings){
 if(child(c,'f'))return badCell;
 const t=c.getAttribute('t'),v=child(c,'v')?.textContent??'';
 if(t==='inlineStr')return rich(child(c,'is'));
 if(t==='s'){
  if(!/^\d{1,6}$/.test(v)||!Object.hasOwn(strings,Number(v)))throw Error(warning);
  return strings[Number(v)];
 }
 if(!v)return '';
 if(t==='str')return v;
 if(t==='d'&&/^\d{4}-\d{2}-\d{2}(?:T.*)?$/.test(v))return v.slice(0,10);
 // Never apply formulas, number/date formatting, Excel serials, or scientific notation.
 if(!t||t==='n')return /^\d{1,15}$/.test(v)?v:badCell;
 return badCell;
}
export async function openWorkbook(file){
 if(!/\.xlsx$/i.test(file.name??''))throw Error('只支援 .xlsx。舊版 .xls 請先另存為 .xlsx。');
 if(file.size>2*MiB)throw Error('Excel 檔案上限為 2 MB，請拆檔。');
 let seen=0,total=0;const names=new Set();
 const entries=unzipSync(new Uint8Array(await file.arrayBuffer()),{filter:e=>{
  if(++seen>512)throw Error(warning);
  if(!pathOK(e.name))return false;
  if(names.has(e.name))throw Error(warning);
  names.add(e.name);
  const upper=Math.max(e.size,e.originalSize);
  if(!Number.isSafeInteger(upper)||upper>3*MiB||(total+=upper)>8*MiB)throw Error(warning);
  return true;
 }});
 const workbook=documentOf(entries,'xl/workbook.xml'), rels=documentOf(entries,'xl/_rels/workbook.xml.rels');
 if(workbook.localName!=='workbook'||rels.localName!=='Relationships')throw Error(warning);
 const ids=new Map();
 for(const rel of direct(rels,'Relationship')){
  if(!/\/worksheet$/.test(rel.getAttribute('Type')??'')||rel.getAttribute('TargetMode')==='External')continue;
  const t=rel.getAttribute('Target')??'';
  const p=t.startsWith('/xl/')?t.slice(1):'xl/'+t;
  if(pathOK(p)&&p.startsWith('xl/worksheets/')&&entries[p]){
   const id=rel.getAttribute('Id');if(!id||ids.has(id))throw Error(warning);
   ids.set(id,p);
  }
 }
 const descriptors=direct(child(workbook,'sheets'),'sheet').flatMap(s=>{
  const id=Array.from(s.attributes).find(a=>a.localName==='id')?.value;
  const path=ids.get(id);
  if(!path||s.getAttribute('state')==='hidden'||s.getAttribute('state')==='veryHidden')return [];
  return [{name:(s.getAttribute('name')??'工作表').slice(0,40),path}];
 });
 if(!descriptors.length||descriptors.length>30)throw Error(warning);
 let strings;
 return {
  sheetNames:descriptors.map(s=>s.name),
  rows(index){
   if(!Number.isInteger(index)||!descriptors[index])throw Error(warning);
   strings??=entries['xl/sharedStrings.xml']?direct(documentOf(entries,'xl/sharedStrings.xml'),'si').map(rich):[];
   const sheet=documentOf(entries,descriptors[index].path);
   if(sheet.localName!=='worksheet')throw Error(warning);
   const out=[];let prev=0;
   for(const row of direct(child(sheet,'sheetData'),'row')){
    const line=Number(row.getAttribute('r'));
    if(!Number.isInteger(line)||line<=prev||line>1048576)throw Error(warning);
    prev=line;
    const cells=[];let last=-1;
    for(const cell of direct(row,'c')){
     const p=position(cell.getAttribute('r'));
     if(p.col<=last||p.row!==line)throw Error(warning);
     last=p.col;
     const v=value(cell,strings);
     if(v==='')continue;
     if(p.col>=60)throw Error('Excel 最多支援 60 欄，請先移除多餘欄位。');
     if(typeof v==='string'&&v.length>10000)throw Error(warning);
     cells[p.col]=v;
    }
    if(cells.length)out.push({line,cells});
    if(out.length>175)throw Error('Excel 內容過多，請拆檔（每次最多匯入 150 筆訂單）。');
   }
   return out;
  }
 };
}
