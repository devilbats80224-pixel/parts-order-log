import {unzipSync} from './vendor/fflate.mjs';

const MiB=1024*1024;
const warning='這份 Excel 的格式或大小超出可讀範圍。請另存為 .xlsx 或把資料拆成較小的檔案。';
const direct=(n,x)=>Array.from(n?.children??[]).filter(c=>c.localName===x);
const child=(n,x)=>direct(n,x)[0];
const pathOK=x=>/^xl\/(?:workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|styles\.xml|worksheets\/[A-Za-z0-9_.-]+\.xml)$/.test(x);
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
const dateFormats=new Set([14,15,16,17,22]);
function xlDate(serial,system1904){
 if(!/^\d{1,8}(?:\.\d+)?$/.test(serial))return badCell;
 const day=Math.floor(Number(serial));
 if(!Number.isFinite(day)||day>2958465||(!system1904&&(day===0||day===60)))return badCell;
 const epoch=system1904?Date.UTC(1904,0,1):Date.UTC(1899,11,day<60?31:30);
 const iso=new Date(epoch+day*86400000).toISOString().slice(0,10);
 return /^\d{4}-\d{2}-\d{2}$/.test(iso)?{isoDate:iso}:badCell;
}
function sheetStyles(entries){
 if(!entries['xl/styles.xml'])return [0];
 const doc=documentOf(entries,'xl/styles.xml');
 if(doc.localName!=='styleSheet')throw Error(warning);
 const custom=new Set(),zeroes=new Map();
 for(const n of direct(child(doc,'numFmts'),'numFmt')){
  const raw=n.getAttribute('formatCode')??'';
  if(/^0{2,15}$/.test(raw))zeroes.set(Number(n.getAttribute('numFmtId')),raw.length);
  const fmt=raw.replace(/"(?:[^"]|"")*"|\[[^\]]*\]|\\./g,'');
  if(/y/i.test(fmt)&&/m/i.test(fmt)&&/d/i.test(fmt))custom.add(Number(n.getAttribute('numFmtId')));
 }
 return direct(child(doc,'cellXfs'),'xf').map(n=>{
  const fmt=Number(n.getAttribute('numFmtId')??'0');
  return dateFormats.has(fmt)||custom.has(fmt)?'date':zeroes.has(fmt)?{zeroes:zeroes.get(fmt)}:fmt;
 });
}
function value(c,strings,styles,system1904,catalog){
 if(child(c,'f'))return badCell;
 const t=c.getAttribute('t'),v=child(c,'v')?.textContent??'';
 if(t==='inlineStr')return rich(child(c,'is'));
 if(t==='s'){
  if(!/^\d{1,6}$/.test(v)||!Object.hasOwn(strings,Number(v)))throw Error(warning);
  return strings[Number(v)];
 }
 if(!v)return '';
 if(t==='str')return v;
 if(t==='d'&&/^\d{4}-\d{2}-\d{2}(?:T.*)?$/.test(v))return {isoDate:v.slice(0,10)};
 // Only known date formats are decoded, and only the ETA mapping can read them.
 // Never convert to a numeric ID if an Excel display format may hide digits, e.g. 00012.
 if(!t||t==='n'){
  const pos=c.getAttribute('s')??'0';
  if(!/^\d{1,6}$/.test(pos))return badCell;
  const format=styles[Number(pos)];
  if(format==='date')return xlDate(v,system1904);
  if(catalog&&format?.zeroes&&/^\d{1,15}$/.test(v))return v.padStart(format.zeroes,'0');
  if(catalog&&[0,2,4,7,8].includes(format)&&/^\d{1,8}\.\d{1,2}$/.test(v))return {number:v};
  return [0,1].includes(format)&&/^\d{1,15}$/.test(v)?v:badCell;
 }
 return badCell;
}
export async function openWorkbook(file,{catalog=false}={}){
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
 const system1904=['1','true'].includes(child(workbook,'workbookPr')?.getAttribute('date1904'));
 let strings,styles;
 return {
  sheetNames:descriptors.map(s=>s.name),
  rows(index){
   if(!Number.isInteger(index)||!descriptors[index])throw Error(warning);
   strings??=entries['xl/sharedStrings.xml']?direct(documentOf(entries,'xl/sharedStrings.xml'),'si').map(rich):[];
   styles??=sheetStyles(entries);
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
     const v=value(cell,strings,styles,system1904,catalog);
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
