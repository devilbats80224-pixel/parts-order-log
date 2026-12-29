const str=(v,max=120)=>String(v??'').trim().slice(0,max);
const norm=v=>str(v).normalize('NFKC').toUpperCase();
const id=()=>globalThis.crypto.randomUUID();
const BASE=Object.freeze(Object.fromEntries([
 ['machineModel','機型'],['machine','機台'],['name','品名'],['vendor','廠商料號'],['internal','台積料號'],
 ['qty','數量'],['unitCents','單價'],['totalCents','總價'],['eta','預計交期'],
 ['mr','MR 單號'],['po','PO 單號'],['received','已到料']
]));
const labelKey=v=>norm(v).replace(/\s+/g,'');
const CATALOG=['machineModel','machine','name','vendor','internal','unitCents'];
export const customFields=(s,scope='orders')=>scope==='parts'?(s.catalogFields??[]):s.fields;
const baseFor=scope=>scope==='parts'?CATALOG.map(k=>[k,BASE[k]]):Object.entries(BASE);
export function layout(s,scope='orders'){
 const fallback=new Map([...baseFor(scope),...customFields(s,scope).map(f=>[f.id,f.label])]);
 const result=[];
 for(const c of (scope==='parts'?s.catalogLayout:s.columnLayout)??[]){
  if(!fallback.has(c.id))continue;
  result.push({id:c.id,label:c.label});fallback.delete(c.id);
 }
 if(fallback.has('machineModel')){result.unshift({id:'machineModel',label:fallback.get('machineModel')});fallback.delete('machineModel');}
 for(const [id,label] of fallback)result.push({id,label});
 return result;
}
const same=(a,b)=>Array.isArray(a)&&a.length===b.length&&a.every((x,i)=>x?.id===b[i].id&&x.label===b[i].label);
export function matchesPartKey(part,key){
 if(typeof key!=='string'||!key.trim()||key.trim().length>120)return false;
 const wanted=norm(key);
 return [part.vendor,part.internal].some(code=>code&&norm(code)===wanted);
}
export const lookupOffers=(s,key)=>s.parts.filter(p=>matchesPartKey(p,key));
export const lookup=(s,key)=>{
 const matches=lookupOffers(s,key);
 return matches.length===1?matches[0]:undefined;
};
export const fresh=()=>({revision:0,fields:[],orders:[],parts:[
 {id:'sample-a',machine:'示範機台 A',name:'清潔墊（示範）',vendor:'DEMO-P-101',internal:'DEMO-T-101',cents:12500},
 {id:'sample-b',machine:'示範機台 B',name:'密封環（示範）',vendor:'DEMO-P-102',internal:'DEMO-T-102',cents:48000},
 {id:'sample-c',machine:'示範機台 A',name:'濾芯（示範）',vendor:'DEMO-P-103',internal:'DEMO-T-103',cents:135050}]});
export function money(v){
 const m=/^(\d{1,8})(?:\.(\d{1,2}))?$/.exec(str(v));
 if(!m) throw Error('單價最多 8 位整數、2 位小數，且不能是負數。');
 return Number(m[1])*100+Number((m[2]??'').padEnd(2,'0'));
}
function date(v){
 const a=str(v); if(!a)return '';
 if(!/^\d{4}-\d{2}-\d{2}$/.test(a))throw Error('請輸入有效的日期。');
 const d=new Date(a+'T00:00:00Z');
 if(!Number.isFinite(+d)||d.toISOString().slice(0,10)!==a)throw Error('請輸入有效的日期。');
 return a;
}
const custom=(s,v,scope='orders')=>Object.fromEntries(customFields(s,scope).map(f=>[f.id,str(v?.[f.id],500)]));
const details=(s,v)=>({eta:date(v.eta),mr:str(v.mr),po:str(v.po),received:v.received===true,custom:custom(s,v.custom)});
export const activeOrders=s=>s.orders;
export const activeParts=s=>s.parts;
export const orderGroupId=o=>o.batchId??o.id;
const referenceTail=id=>id.replaceAll('-','').slice(-12).toUpperCase();
export const orderReference=o=>'訂單列 '+referenceTail(o.id);
export const orderBatchReference=id=>'批次 '+referenceTail(id);
const taipeiTime=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const storedTime=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T/.test(v)&&Number.isFinite(Date.parse(v))?new Date(v).toISOString():null;
export function formatOpenedAt(value){
 const iso=storedTime(value);if(!iso)return '時間未記錄';
 const f=Object.fromEntries(taipeiTime.formatToParts(new Date(iso)).map(p=>[p.type,p.value]));
 return f.year+'-'+f.month+'-'+f.day+' '+f.hour+':'+f.minute;
}
export function hiddenColumns(s,scope='orders'){return s.hiddenColumns?.[scope]??[];}
export function visibleLayout(s,scope='orders'){
 const hidden=new Set(hiddenColumns(s,scope));
 return layout(s,scope).filter(c=>!hidden.has(c.id));
}
function totalFor(qty,cents){
 const result=qty*cents;
 if(!Number.isSafeInteger(result)||result<0||result>1e14)throw Error('訂單金額超過可精確處理的範圍。');
 return result;
}
export function orderBatches(s){
 const groups=new Map(), anchored=new Map();
 const addOpening=(g,o)=>{
  if(Object.hasOwn(o,'batchOpenedAt')){
   const t=storedTime(o.batchOpenedAt), old=anchored.get(g.id);
   if(t&&(!old||t<old))anchored.set(g.id,t);
  }else{
   const t=storedTime(o.createdAt);
   if(t&&(!g.openedAt||t<g.openedAt))g.openedAt=t;
  }
 };
 for(const o of activeOrders(s)){
  const key=orderGroupId(o);
  let g=groups.get(key);
  if(!g){g={id:key,rows:[],totalCents:0,openedAt:null,note:''};groups.set(key,g);}
  addOpening(g,o);
  if(!g.note&&typeof o.batchNote==='string')g.note=o.batchNote;
  g.rows.push(o);
  g.totalCents+=totalFor(o.qty,o.unitCents);
  if(!Number.isSafeInteger(g.totalCents))throw Error('整張訂單總價超過可精確處理的範圍。');
 }
 for(const {record} of s.removedOrders??[]){const g=groups.get(orderGroupId(record));if(g)addOpening(g,record);}
 for(const [id,t] of anchored)groups.get(id).openedAt=t;
 for(const [id,g] of groups){const t=storedTime(s.orderOpenings?.[id]);if(t&&(!g.openedAt||t<g.openedAt))g.openedAt=t;}
 return [...groups.values()];
}
const chronologicalOrders=s=>orderBatches(s).reverse().sort((a,b)=>(a.openedAt??'').localeCompare(b.openedAt??''));
function orderNumbersFor(s, all=chronologicalOrders(s)){
 const numbers=new Map(Object.entries(s.orderNumbers??{}));
 let high=0;
 for(const n of numbers.values())if(n>high)high=n;
 function reserve(id){
  if(!numbers.has(id))numbers.set(id,++high);
 }
 // Upgrade keeps the visible pre-upgrade numbers. Historical numbers for already
 // hidden legacy orders were not recorded, so reserve unused numbers for those.
 for(const g of all)reserve(g.id);
 for(const entry of s.removedOrders??[])reserve(orderGroupId(entry.record));
 return numbers;
}
export function numberedOrderBatches(s){
 const all=chronologicalOrders(s),numbers=orderNumbersFor(s,all);
 return all.map(g=>({...g,number:numbers.get(g.id)}));
}
export const orderNumberLabel=n=>'第 '+n+' 單';
export function removedOrderBatches(s){
 const groups=new Map(),numbers=orderNumbersFor(s);
 for(const entry of s.removedOrders??[]){
  if(typeof entry.batchRemovalId!=='string'||!entry.batchRemovalId)continue;
  const key=orderGroupId(entry.record);
  let group=groups.get(entry.batchRemovalId);
  if(!group){group={removalId:entry.batchRemovalId,id:key,number:numbers.get(key),rows:[]};groups.set(entry.batchRemovalId,group);}
  if(group.id!==key)throw Error('已移除訂單的資料不一致。');
  group.rows.push(entry);
 }
 return [...groups.values()];
}
export function removedOrderRows(s){
 const numbers=orderNumbersFor(s),pending=new Set(removedOrderBatches(s).map(g=>g.id));
 return (s.removedOrders??[]).filter(r=>!r.batchRemovalId).map(r=>({...r,number:numbers.get(orderGroupId(r.record)),pendingBatch:pending.has(orderGroupId(r.record))}));
}
export function orderPeriods(groups){
 const years=new Map();
 for(const g of groups){
  const stamp=formatOpenedAt(g.openedAt);
  const year=g.openedAt?stamp.slice(0,4):'unknown',month=g.openedAt?stamp.slice(0,7):'unknown',
   day=g.openedAt?stamp.slice(0,10):'unknown';
  if(!years.has(year))years.set(year,{id:'y:'+year,label:year==='unknown'?'時間未記錄':year+' 年',months:new Map(),count:0});
  const y=years.get(year);y.count++;
  if(!y.months.has(month))y.months.set(month,{id:'m:'+month,label:month==='unknown'?'月份未記錄':Number(month.slice(-2))+' 月',days:new Map(),count:0});
  const m=y.months.get(month);m.count++;
  if(!m.days.has(day))m.days.set(day,{id:'d:'+day,label:day==='unknown'?'日期未記錄':Number(day.slice(-2))+' 日',groups:[]});
  m.days.get(day).groups.push(g);
 }
 return [...years.values()];
}
export function filterOrderBatches(s,{from='',to='',query='',arrival='all',orderArrival='all'}={}){
 const clean=norm(query).replace(/第\s*(\d+)\s*單/g,'第$1單');
 const keywords=clean.split(/\s+/).filter(Boolean);
 if(from&&to&&from>to)return [];
 return numberedOrderBatches(s).reverse().flatMap(g=>{
  if(orderArrival!=='all'&&g.rows.every(o=>o.received)===(orderArrival==='open'))return [];
  const time=formatOpenedAt(g.openedAt), day=g.openedAt?time.slice(0,10):'';
  if((from&&(!day||day<from))||(to&&(!day||day>to)))return [];
  const visibleRows=g.rows.filter(o=>{
   if(arrival!=='all'&&o.received!==(arrival==='received'))return false;
   const searchable=[o.name,o.machineModel,o.machine,o.vendor,o.internal,o.mr,o.po,g.note,orderReference(o),orderBatchReference(g.id),'第'+g.number+'單',
    time,...Object.values(o.custom??{})].join(' ').normalize('NFKC').toUpperCase();
   return keywords.every(k=>searchable.includes(k));
  });
  return visibleRows.length?[{...g,visibleRows}]:[];
 });
}
function setOrders(s,orders){orderBatches({orders});s.orders=orders;}
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
function checkKeys(o,keys){
 if(!object(o)||!Object.keys(o).length||Object.keys(o).some(k=>!keys.includes(k)))throw Error('不允許編輯這些欄位。');
}
function checkRev(s,a){
 if(!Number.isSafeInteger(a.baseRevision)||a.baseRevision!==s.revision)throw Error('另一個人已更新了資料，請重新載入再試。');
}
function checkVersion(a,o){
 if(!Number.isSafeInteger(a.version)||a.version!==o.version)throw Error('訂單版本已變更，請重新載入再試。');
}
function requireScope(a){
 if(!['orders','parts'].includes(a.scope))throw Error('找不到這個資料分類。');
 return a.scope;
}
function qtyFor(value){
 if((typeof value!=='string'&&typeof value!=='number')||!/^\d{1,6}$/.test(String(value))||Number(value)<1)
   throw Error('數量須為 1 到 999999 的整數。');
 return Number(value);
}
function priceFor(v){
 if(typeof v!=='string'&&typeof v!=='number')throw Error('單價格式不正確。');
 return money(v);
}
function textFor(v,max=120){
 if(typeof v!=='string'||v.trim().length>max)throw Error('欄位內容格式不正確或過長。');
 return v.trim();
}
function customPatch(s,prev,v,scope){
 if(!object(v))throw Error('自訂欄位內容格式不正確。');
 const ids=new Set(customFields(s,scope).map(f=>f.id));
 const next={...prev};
 for(const [id,value] of Object.entries(v)){
  if(!ids.has(id))throw Error('不允許編輯已移除或不存在的欄位。');
  next[id]=textFor(value,500);
 }
 return next;
}
function archivedValues(s,o,scope='orders'){
 const ids=(s.removedFields?.[scope]??[]).map(entry=>entry.field.id);
 return Object.fromEntries(ids.filter(k=>Object.hasOwn(o?.custom??{},k)).map(k=>[k,o.custom[k]]));
}
export const catalogUnitCents=p=>Number.isSafeInteger(p?.cents)&&p.cents>=0?p.cents:null;
const catalogIncomplete=p=>!p.name||(!p.machine&&!Array.isArray(p.inlineMachines))||catalogUnitCents(p)===null;
function stockValid(s,p,{allowPartial=false}={}){
 if(!p.vendor&&!p.internal)throw Error(allowPartial?'請填至少一種料號。':'請填品名、機台及至少一種料號。');
 if(!allowPartial&&catalogIncomplete(p))throw Error('請填品名、機台及至少一種料號。');
 if(p.vendor&&s.parts.some(x=>x.id!==p.id&&x.vendor&&norm(x.vendor)===norm(p.vendor)))
   throw Error('廠商料號重複，請編輯既有料件。');
 if(!p.vendor&&s.parts.some(x=>x.id!==p.id&&!x.vendor&&norm(x.internal)===norm(p.internal)))
   throw Error('此台積料號已有未填廠商料號的資料；要增加供應料件請填不同的廠商料號。');
}
function editOrderRow(s,a){
 const old=s.orders.find(o=>o.id===a.id);
 if(!old)throw Error('找不到這筆訂單。');
 checkVersion(a,old);
 checkKeys(a.patch,['machineModel','machine','name','vendor','internal','qty','price','eta','mr','po','received','custom']);
 const next={...old};
 for(const [k,v] of Object.entries(a.patch)){
  if(k==='price')next.unitCents=priceFor(v);
  else if(k==='qty')next.qty=qtyFor(v);
  else if(k==='eta')next.eta=date(textFor(v));
  else if(k==='received'){
   if(typeof v!=='boolean')throw Error('到料狀態須為是或否。');
   next.received=v;
  }else if(k==='custom')next.custom=customPatch(s,old.custom,v,'orders');
  else next[k]=textFor(v);
 }
 if(!next.name||!next.machine||(!next.vendor&&!next.internal))throw Error('請填品名、機台及至少一種料號。');
 next.totalCents=totalFor(next.qty,next.unitCents);
 next.version=old.version+1;next.updatedAt=new Date().toISOString();
 setOrders(s,s.orders.map(o=>o.id===next.id?next:o));
}
function editCatalogRow(s,a){
 checkRev(s,a);
 const old=s.parts.find(p=>p.id===a.id);
 if(!old)throw Error('找不到這筆料件。');
 checkKeys(a.patch,['machineModel','machine','name','vendor','internal','price','custom']);
 const next={...old};
 if(Object.hasOwn(a.patch,'machine')&&Array.isArray(old.inlineMachines))throw Error('請在機台欄編輯完整機台清單。');
 for(const [k,v] of Object.entries(a.patch)){
  if(k==='price')next.cents=priceFor(v);
  else if(k==='custom')next.custom=customPatch(s,old.custom,v,'parts');
  else next[k]=textFor(v);
 }
 stockValid(s,next,{allowPartial:catalogIncomplete(old)});
 s.parts=s.parts.map(p=>p.id===next.id?next:p);
}
function trashRow(s,a,attribution){
 const scope=requireScope(a),isOrder=scope==='orders';
 const key=isOrder?'removedOrders':'removedParts',trash=s[key]??[];
 if(!isOrder)checkRev(s,a);
 const items=s[scope],now=new Date().toISOString();
 if(a.type==='row-remove'){
  const i=items.findIndex(o=>o.id===a.id);
  if(i<0)throw Error('找不到要移除的那一列。');
  const o=items[i];
  if(isOrder)checkVersion(a,o);
  const record=isOrder?{...o,version:o.version+1,updatedAt:now}:o;
  s[key]=[...trash,{record,index:i,removedAt:now,...(isOrder?attribution:{})}];
  s[scope]=items.filter(o=>o.id!==a.id);
 }else{
  const entry=trash.find(x=>x.record.id===a.id);
  if(!entry)throw Error('找不到要復原的那一列。');
  if(isOrder&&trash.some(t=>t.batchRemovalId&&orderGroupId(t.record)===orderGroupId(entry.record)))throw Error('請先還原整張訂單。');
  if(items.some(o=>o.id===a.id))throw Error('相同記錄已經在清單上。');
  if(isOrder)checkVersion(a,entry.record);
  else stockValid(s,entry.record);
  const restored=isOrder?{...entry.record,version:entry.record.version+1,updatedAt:now}:entry.record;
  const rebuilt=[...items];rebuilt.splice(entry.index,0,restored);
  if(isOrder)setOrders(s,rebuilt);else s.parts=rebuilt;
  s[key]=trash.filter(x=>x.record.id!==a.id);
 }
}
function trashBatch(s,a,attribution){
 checkRev(s,a);
 const trash=s.removedOrders??[],now=new Date().toISOString();
 if(a.type==='batch-remove'){
  checkKeys(a,['type','batchId','baseRevision','actor']);
  if(typeof a.batchId!=='string'||!a.batchId)throw Error('找不到這張訂單。');
  const group=orderBatches(s).find(g=>g.id===a.batchId);
  if(!group)throw Error('找不到這張訂單。');
  const removalId=id(),chosen=new Set(group.rows.map(o=>o.id));
  const entries=s.orders.flatMap((o,index)=>chosen.has(o.id)?[{record:{...o,version:o.version+1,updatedAt:now},index,removedAt:now,batchRemovalId:removalId,...attribution}]:[]);
  const next=s.orders.filter(o=>!chosen.has(o.id));
  setOrders(s,next);s.removedOrders=[...trash,...entries];
 }else{
  checkKeys(a,['type','removalId','baseRevision','actor']);
  if(typeof a.removalId!=='string'||!a.removalId)throw Error('找不到要還原的訂單。');
  const group=removedOrderBatches(s).find(g=>g.removalId===a.removalId);
  if(!group)throw Error('找不到要還原的訂單。');
  if(s.orders.some(o=>orderGroupId(o)===group.id||group.rows.some(x=>x.record.id===o.id)))throw Error('這張訂單已有現行紀錄，請重新載入核對。');
  const rebuilt=[...s.orders];
  for(const entry of [...group.rows].sort((a,b)=>a.index-b.index)){
   rebuilt.splice(entry.index,0,{...entry.record,version:entry.record.version+1,updatedAt:now});
  }
  setOrders(s,rebuilt);s.removedOrders=trash.filter(x=>x.batchRemovalId!==a.removalId);
 }
}
function orderTrashOperation(s,a,role,numbers,boundOrderActor){
 checkRev(s,a);
 const delegated=role==='member'&&(a.type==='batch-remove'||a.type==='row-remove'&&a.scope==='orders');
 if(!['owner','local'].includes(role)&&!delegated)throw Error('只有管理者可以操作已刪除訂單。');
 if(delegated&&Object.hasOwn(a,'actor'))throw Error('成員不得自行指定身分。');
 const actor=delegated?boundOrderActor:a.actor,actorLimit=delegated?123:80;
 if(typeof actor!=='string'||!actor.trim()||actor.trim().length>actorLimit||/[\x00-\x1f\x7f]/u.test(actor))throw Error(delegated?'成員尚未綁定姓名或工號及刪除權限。':'請填寫有效的姓名或工號。');
 const attribution={actor:actor.trim(),actorKind:delegated?'invite-bound':'self-reported',role};
 const batch=a.type.startsWith('batch-'),removing=a.type.endsWith('-remove'),purging=a.type.endsWith('-purge');
 const trash=s.removedOrders??[];
 let rows,key;
 if(batch){
  const g=removing?orderBatches(s).find(x=>x.id===a.batchId):removedOrderBatches(s).find(x=>x.removalId===a.removalId);
  if(!g)throw Error('找不到指定訂單。');
  key=g.id;rows=removing?g.rows:g.rows.map(x=>x.record);
 }else{
  checkKeys(a,['type','scope','id','version','baseRevision','actor',...(purging?['confirmNumber','confirmCount']:[])]);
  const entry=removing?null:trash.find(x=>x.record.id===a.id);
  const row=removing?s.orders.find(x=>x.id===a.id):entry?.record;
  if(!row)throw Error('找不到指定訂單列。');
  if(entry?.batchRemovalId)throw Error('請以整張訂單操作。');
  checkVersion(a,row);key=orderGroupId(row);rows=[row];
 }
 const number=numbers[key],count=rows.length;
 if(!Number.isSafeInteger(number)||!count)throw Error('無法確認原訂單單號與筆數。');
 if(purging){
  if(batch)checkKeys(a,['type','removalId','baseRevision','actor','confirmNumber','confirmCount']);
  if(a.confirmNumber!==number||a.confirmCount!==count)throw Error('永久刪除確認的原單號或筆數不符。');
  const removedIds=new Set(rows.map(x=>x.id));
  if(s.orders.some(x=>removedIds.has(x.id)))throw Error('指定資料仍在現行訂單，不得永久刪除。');
  const remaining=trash.filter(x=>batch?x.batchRemovalId!==a.removalId:x.record.id!==a.id);
  // Keep the opening time for a surviving legacy row even if the purged row
  // supplied its earliest timestamp. No order contents remain in the audit.
  const survivors=[...s.orders,...remaining.map(x=>x.record)].filter(x=>orderGroupId(x)===key);
  if(survivors.length){
   const group=orderBatches(s).find(x=>x.id===key)??orderBatches({orders:trash.map(x=>x.record),orderOpenings:s.orderOpenings}).find(x=>x.id===key);
   if(group?.openedAt)s.orderOpenings={...s.orderOpenings,[key]:group.openedAt};
  }else if(s.orderOpenings&&Object.hasOwn(s.orderOpenings,key)){const next={...s.orderOpenings};delete next[key];s.orderOpenings=next;}
  s.removedOrders=remaining;
 }else if(batch)trashBatch(s,a,attribution);
 else trashRow(s,a,attribution);
 s.orderAudit=[...(s.orderAudit??[]),{at:new Date().toISOString(),number,count,action:a.type,...attribution}];
}
function trashField(s,a){
 const scope=requireScope(a);checkRev(s,a);
 const fields=customFields(s,scope),all=layout(s,scope);
 const list=s.removedFields?.[scope]??[];
 const fieldsKey=scope==='parts'?'catalogFields':'fields';
 const layoutKey=scope==='parts'?'catalogLayout':'columnLayout';
 if(a.type==='field-remove'){
  const index=fields.findIndex(f=>f.id===a.id), columnIndex=all.findIndex(f=>f.id===a.id);
  if(index<0||columnIndex<0)throw Error('只有自訂欄位能移除；基本欄位可隱藏。');
  if(visibleLayout(s,scope).length===1&&!hiddenColumns(s,scope).includes(a.id))throw Error('清單至少要保留一個顯示欄位。');
  const entry={field:fields[index],index,column:all[columnIndex],columnIndex,removedAt:new Date().toISOString()};
  s[fieldsKey]=fields.filter(f=>f.id!==a.id);s[layoutKey]=all.filter(f=>f.id!==a.id);
  s.removedFields={...s.removedFields,[scope]:[...list,entry]};
 }else{
  const entry=list.find(e=>e.field.id===a.id);
  if(!entry)throw Error('找不到要復原的自訂欄位。');
  if(all.some(x=>x.id===a.id||labelKey(x.label)===labelKey(entry.column.label))||
     fields.some(x=>labelKey(x.label)===labelKey(entry.field.label)))throw Error('欄位名稱重複，請先改名再復原。');
  const nextFields=[...fields],nextCols=[...all];
  nextFields.splice(entry.index,0,entry.field);nextCols.splice(entry.columnIndex,0,entry.column);
  s[fieldsKey]=nextFields;s[layoutKey]=nextCols;
  s.removedFields={...s.removedFields,[scope]:list.filter(x=>x.field.id!==a.id)};
 }
}
function setVisibility(s,a){
 const scope=requireScope(a);checkRev(s,a);
 if(typeof a.hidden!=='boolean'||!baseFor(scope).some(([id])=>id===a.id))throw Error('只有基本欄位支援這個隱藏操作。');
 const hidden=new Set(hiddenColumns(s,scope));
 if(a.hidden){
  if(!hidden.has(a.id)&&visibleLayout(s,scope).length===1)throw Error('清單至少要保留一個顯示欄位。');
  hidden.add(a.id);
 }else hidden.delete(a.id);
 s.hiddenColumns={...s.hiddenColumns,[scope]:[...hidden]};
}

export const catalogClasses=s=>s.catalogClasses??[];
const parentKind={model:null,machine:'model',module:'machine'};
const categoryLabel=v=>{
 if(typeof v!=='string'||!v.trim()||v.trim().length>80||/[\x00-\x1f]/.test(v.trim()))throw Error('分類名稱須為 1 到 80 字。');
 return v.trim();
};
function checkClass(list,v,except=''){
 if(!Object.hasOwn(parentKind,v.kind)||
    (v.kind==='model'?v.parentId!=='':list.find(n=>n.id===v.parentId)?.kind!==parentKind[v.kind]))
   throw Error('請依機型、機台、部位／模組選擇上層分類。');
 if(list.some(n=>n.id!==except&&n.kind===v.kind&&n.parentId===v.parentId&&labelKey(n.label)===labelKey(v.label)))
   throw Error('這個分類內已有相同名稱。');
}
function catalogPathOf(list,id){
 const byId=new Map(list.map(n=>[n.id,n]));
 const path=[];
 let current=byId.get(id);
 while(current&&path.length<3){path.unshift(current);current=byId.get(current.parentId);}
 return path;
}
export const catalogPath=(s,id)=>catalogPathOf(catalogClasses(s),id);
export function splitMachineNames(value){
 const parts=String(value??'').split(/[,，、;；+＋\r\n]+|\s+[/／]\s+/u).map(x=>x.trim()).filter(Boolean);
 const names=parts.flatMap(x=>{
  const words=x.split(/\s+/u);
  return words.length>1&&words.every(v=>/^[A-Z0-9_.-]+$/i.test(v)&&/\d/.test(v))?words:[x];
 });
 return [...new Map(names.map(v=>[labelKey(v),v])).values()];
}
// This new-model form allows spaces as separators. Quote a machine name
// containing spaces; leaving quotes open must never create bogus children.
export function splitNewModelMachineNames(value,maxLength=2000){
 if(typeof value!=='string'||value.length>maxLength)throw Error('手動輸入機台最多 '+maxLength+' 字。');
 const names=[],sep=/[\s,，、;；]/u;
 let item='',quoted=false;
 for(let i=0;i<value.length;i++){
  const character=value[i];
  if(character==='"'){
   if(quoted&&value[i+1]==='"'){item+='"';i++;continue;}
   quoted=!quoted;continue;
  }
  if(!quoted&&sep.test(character)){
   if(item.trim())names.push(item.trim());
   item='';
  }else item+=character;
 }
 if(quoted)throw Error('有空格的機台名稱，請用一對雙引號包住。');
 if(item.trim())names.push(item.trim());
 return names;
}
export function newModelMachineCandidates(s){
 const nodes=catalogClasses(s), models=new Map(nodes.filter(n=>n.kind==='model').map(n=>[n.id,n]));
 const stored=nodes.filter(n=>n.kind==='machine'&&models.has(n.parentId)).map(n=>({
  key:'class:'+n.id,label:n.label,where:models.get(n.parentId).label+' › 分類',partIds:[],
 }));
 const observed=new Map(),scopedNames=new Set(stored.map(x=>labelKey(x.label)));
 const storedScopes=new Set(nodes.filter(n=>n.kind==='machine'&&models.has(n.parentId))
  .map(n=>JSON.stringify([labelKey(models.get(n.parentId).label),labelKey(n.label)])));
 for(const row of [...activeParts(s),...activeOrders(s)]){
  const model=typeof row.machineModel==='string'?row.machineModel.trim():'';
  for(const label of (Array.isArray(row.inlineMachines)?row.inlineMachines:splitMachineNames(row.machine))){
   if(label.length>80||/[\x00-\x1f]/.test(label))continue;
   const nameKey=labelKey(label);
   if(labelKey(model))scopedNames.add(nameKey);
   const scope=JSON.stringify([labelKey(model),nameKey]);
   const key='record:'+scope;
   if(!storedScopes.has(scope)&&!observed.has(key)){
    observed.set(key,{key,label,where:model?model+' › 既有紀錄':'既有紀錄（未指定機型）',partIds:[]});
   }
  }
 }
 for(const part of activeParts(s)){
  const names=splitMachineNames(part.machine);
  const key=labelKey(names[0]??'');
  // An explicitly cleared category stays cleared. Only an exact, unique
  // recorded tool with no evidence of another model can group these rows.
  if(names.length===1&&!labelKey(part.machineModel)&&!Array.isArray(part.classIds)&&
      !scopedNames.has(key)){
   observed.get('record:'+JSON.stringify(['',key]))?.partIds.push(part.id);
  }
 }
 return [...stored,...observed.values()];
}
export const purchaseDefaultMachine=part=>Array.isArray(part?.inlineMachines)?(part.machine??''):(splitMachineNames(part?.machine)[0]??'');
export function catalogPathsForPart(s,part){
 if(Array.isArray(part.classIds))return part.classIds.map(id=>catalogPath(s,id)).filter(path=>path.length);
 // A newly created explicit branch must not make existing unscoped
 // legacy rows ambiguous, or place preexisting rows into the new branch.
 const nodes=catalogClasses(s).filter(n=>n.explicitOnly!==true), modelName=labelKey(part.machineModel);
 const visibleRoots=new Set(nodes.filter(n=>n.kind==='model').map(n=>n.id));
 const roots=modelName?nodes.filter(x=>x.kind==='model'&&labelKey(x.label)===modelName):[];
 if(modelName&&roots.length!==1)return [];
 const paths=(Array.isArray(part.inlineMachines)?part.inlineMachines:splitMachineNames(part.machine)).flatMap(name=>{
  const tools=nodes.filter(x=>x.kind==='machine'&&visibleRoots.has(x.parentId)&&labelKey(x.label)===labelKey(name)&&(!modelName||x.parentId===roots[0].id));
  return tools.length===1?[catalogPath(s,tools[0].id)]:[];
 });
 if(paths.length)return paths;
 return roots.length?[[roots[0]]]:[];
}
export function catalogMachineCandidates(s,modelId){
 const nodes=catalogClasses(s),model=nodes.find(n=>n.id===modelId&&n.kind==='model');if(!model)return [];
 const known=new Map(nodes.filter(n=>n.kind==='machine'&&n.parentId===modelId).map(n=>[labelKey(n.label),{label:n.label,id:n.id}]));
 for(const part of activeParts(s)){
  const paths=catalogPathsForPart(s,part);
  if(part.machineModel&&labelKey(part.machineModel)!==labelKey(model.label))continue;
  if(paths.length&&!paths.some(p=>p[0].id===modelId))continue;
  for(const label of (Array.isArray(part.inlineMachines)?part.inlineMachines:splitMachineNames(part.machine)))if(!known.has(labelKey(label)))known.set(labelKey(label),{label,id:''});
 }
 return [...known.values()];
}
export function catalogMachineLabels(s,part){
 const linked=catalogPathsForPart(s,part).map(path=>path.find(n=>n.kind==='machine')?.label).filter(Boolean);
 const labels=Array.isArray(part.inlineMachines)?[...linked,...part.inlineMachines]:(linked.length?linked:splitMachineNames(part.machine));
 const unique=new Map();
 for(const label of labels)if(!unique.has(labelKey(label)))unique.set(labelKey(label),label);
 return [...unique.values()];
}
export function catalogMachineInput(s,part){
 return catalogMachineLabels(s,part).map(name=>/[\s,，、;；"]/u.test(name)?'"'+name.replaceAll('"','""')+'"':name).join('、');
}
const machineInlineLabel=value=>{
 const label=categoryLabel(value);
 if(/[\u2028\u2029]/u.test(label))throw Error('機台名稱不能包含換行。');
 return label;
};
export function catalogMachineEditPlan(s,part,raw){
 const names=new Map();
 for(const value of splitNewModelMachineNames(raw,17000)){
  const label=machineInlineLabel(value),key=labelKey(label);
  if(!names.has(key))names.set(key,label);
 }
 if(names.size>100)throw Error('每筆料件最多記錄 100 台機台。');
 const nodes=catalogClasses(s),models=nodes.filter(n=>n.kind==='model'),rootById=new Map(models.map(x=>[x.id,x]));
 const priorPaths=catalogPathsForPart(s,part);
 const explicitModel=part.machineModel?models.find(x=>labelKey(x.label)===labelKey(part.machineModel)):null;
 const priorModels=[...new Set(priorPaths.map(path=>path[0]?.id).filter(Boolean))];
 const scoped=explicitModel?.id??(!part.machineModel&&priorModels.length===1?priorModels[0]:'');
 const previousManual=new Set((part.inlineMachines??[]).map(labelKey));
 const knownByName=new Map();
 for(const machine of nodes.filter(n=>n.kind==='machine'&&rootById.has(n.parentId))){
  const key=labelKey(machine.label);
  if(!knownByName.has(key))knownByName.set(key,[]);
  knownByName.get(key).push({id:machine.id,modelId:machine.parentId,
   path:rootById.get(machine.parentId).label+' › '+machine.label,
   priorIds:priorPaths.filter(p=>p.some(n=>n.id===machine.id)).map(p=>p.at(-1).id)});
 }
 const groups=[...names].map(([key,label])=>{
  const available=knownByName.get(key)??[];
  const retained=available.filter(x=>x.priorIds.length).map(x=>x.id);
  const matching=available.filter(x=>x.modelId===scoped).map(x=>x.id);
  const planned=retained.length?retained:previousManual.has(key)?[]:!available.length?[]:matching.length===1?matching:null;
  return {key,label,available,planned};
 });
 return {groups,models,scoped};
}
function editCatalogMachines(s,a){
 checkRev(s,a);
 checkKeys(a,['type','id','baseRevision','names','defaultMachine','choices','newMachineModels']);
 const part=s.parts.find(p=>p.id===a.id);
 if(!part)throw Error('找不到這筆料件。');
 const {groups,models}=catalogMachineEditPlan(s,part,a.names);
 const choices=Object.hasOwn(a,'choices')?a.choices:{}, creates=Object.hasOwn(a,'newMachineModels')?a.newMachineModels:{};
 if(!object(choices)||!object(creates)||[...Object.keys(choices),...Object.keys(creates)].some(key=>!groups.some(g=>g.key===key)))
  throw Error('機台選擇已變更，請重新開啟編輯。');
 const list=[...catalogClasses(s)],links=[],unlinked=[];
 const defaultKey=labelKey(textFor(a.defaultMachine,80));
 if(defaultKey&&!groups.some(g=>g.key===defaultKey))throw Error('下單預設機台必須在這份機台清單內。');
 for(const group of groups){
  const {key,label,available,planned}=group;
  const selected=Object.hasOwn(choices,key)?choices[key]:planned;
  if(selected===null)throw Error('請選擇「'+label+'」的機型，或保留為未分類。');
  if(!Array.isArray(selected)||new Set(selected).size!==selected.length||selected.some(id=>!available.some(x=>x.id===id)))
   throw Error('請選擇這台機台實際對應的分類。');
  if(Object.hasOwn(creates,key)){
   const parentId=creates[key];
   if(selected.length||available.length||!models.some(m=>m.id===parentId))throw Error('請選擇可建立新機台的機型。');
   if(list.length>=1000)throw Error('分類已達上限。');
   const child={id:id(),kind:'machine',parentId,label,explicitOnly:true};
   checkClass(list,child);list.push(child);links.push(child.id);
  }else if(selected.length){
   for(const id of selected){
    const hit=available.find(x=>x.id===id);
    links.push(...(hit.priorIds.length?hit.priorIds:[id]));
   }
  }else unlinked.push(label);
 }
 const priorDefault=purchaseDefaultMachine(part);
 const next={...part,classIds:linkIds(list,links),inlineMachines:unlinked,
  machine:defaultKey&&defaultKey===labelKey(priorDefault)?priorDefault:(groups.find(g=>g.key===defaultKey)?.label??'')};
 stockValid(s,next,{allowPartial:catalogIncomplete(part)});
 s.catalogClasses=list;
 s.parts=s.parts.map(row=>row.id===next.id?next:row);
}
export function catalogModelLabels(s,part){
 return [...new Set(catalogPathsForPart(s,part).map(path=>path[0]?.label).filter(Boolean))];
}
export function catalogInClass(s,part,category){
 if(!category)return true;
 const paths=catalogPathsForPart(s,part);
 if(category==='unclassified')return !paths.length;
 return paths.some(path=>path.some(n=>n.id===category));
}
export function catalogBranchIds(s,id){
 const nodes=catalogClasses(s);
 return new Set(nodes.filter(n=>catalogPath(s,n.id).some(k=>k.id===id)).map(n=>n.id));
}
const searchPartText=v=>norm(v).replace(/[\s\-‐‑–—_./]+/g,'');
export function catalogOffers(s,key,limit=25){
 const q=searchPartText(key);
 if(q.length<2)return [];
 const rank=p=>{
  const codes=[p.vendor,p.internal].map(searchPartText).filter(Boolean);
  if(codes.includes(q))return 0;
  if(codes.some(v=>v.startsWith(q)))return 1;
  if(codes.some(v=>v.includes(q)))return 2;
  if(searchPartText(p.name).includes(q))return 3;
  return 4;
 };
 return s.parts.map(p=>[rank(p),p]).filter(([rank])=>rank<4).sort((a,b)=>a[0]-b[0]).slice(0,limit).map(([,p])=>p);
}
function linkIds(list,ids){
 if(!Array.isArray(ids)||ids.length>100||ids.some(k=>typeof k!=='string'||!list.some(n=>n.id===k&&n.kind!=='model')))
  throw Error('請選擇正確的機台或部位／模組。');
 return [...new Set(ids)];
}
function editCatalogClass(s,a){
 checkRev(s,a);
 const list=[...catalogClasses(s)],i=list.findIndex(n=>n.id===a.id);
 const hasInitialMachines=Object.hasOwn(a,'knownMachineKeys')||Object.hasOwn(a,'manualMachineNames');
 if(hasInitialMachines&&(a.op!=='create'||a.kind!=='model'))throw Error('只能在新增機型時一起新增下層機台。');
 if(a.op==='create'){
  const labels=[], toGroup=new Map();
  if(hasInitialMachines){
   const keys=Object.hasOwn(a,'knownMachineKeys')?a.knownMachineKeys:[];
   if(!Array.isArray(keys)||keys.length>25||keys.some(k=>typeof k!=='string'||k.length>300))
    throw Error('每次最多選擇 25 台既有機台。');
   const candidates=new Map(newModelMachineCandidates(s).map(x=>[x.key,x]));
   if(keys.some(k=>!candidates.has(k)))throw Error('有機台已變更，請重新整理後再選。');
   const selected=keys.map(k=>candidates.get(k)), seen=new Set();
   for(const choice of selected)for(const partId of choice.partIds)toGroup.set(partId,labelKey(choice.label));
   for(const value of [...selected.map(x=>x.label),...splitNewModelMachineNames(Object.hasOwn(a,'manualMachineNames')?a.manualMachineNames:'')]){
    const label=categoryLabel(value), key=labelKey(label);
    if(!seen.has(key)){seen.add(key);labels.push(label);}
   }
   if(labels.length>25)throw Error('勾選與輸入合計每次最多 25 台機台。');
  }
  if(list.length+1+labels.length>1000)throw Error('分類已達上限。');
  const n={id:id(),kind:a.kind,parentId:a.parentId??'',label:categoryLabel(a.label),...(labels.length?{explicitOnly:true}:{})};
  checkClass(list,n);list.push(n);
  const children=new Map();
  for(const label of labels){
   const child={id:id(),kind:'machine',parentId:n.id,label,explicitOnly:true};
   checkClass(list,child);list.push(child);children.set(labelKey(label),child.id);
  }
  if(toGroup.size)s.parts=s.parts.map(p=>toGroup.has(p.id)?{...p,classIds:[children.get(toGroup.get(p.id))]}:p);
 }else{
  if(i<0)throw Error('找不到這筆分類。');
  const n=list[i];
  if(a.op==='rename'||a.op==='move'){
   const next=a.op==='rename'?{...n,label:categoryLabel(a.label)}:{...n,parentId:a.parentId};
   checkClass(list,next,n.id);list[i]=next;
  }else if(a.op==='remove'){
   if(list.some(x=>x.parentId===n.id)||[...s.parts,...(s.removedParts??[]).map(e=>e.record)].some(p=>p.classIds?.includes(n.id)))
    throw Error('先處理這個分類的下層或料件關聯，再移除分類。');
   list.splice(i,1);
  }else if(a.op==='remove-tree'){
   const ids=catalogBranchIds(s,n.id);
   const detach=p=>{
    if(!p.classIds?.some(id=>ids.has(id)))return p;
    return {...p,classIds:p.classIds.filter(id=>!ids.has(id))};
   };
   s.parts=s.parts.map(detach);
   if(s.removedParts)s.removedParts=s.removedParts.map(e=>({...e,record:detach(e.record)}));
   s.catalogClasses=list.filter(c=>!ids.has(c.id));
   return;
  }else if(a.op==='reorder'){
   if(a.direction!==-1&&a.direction!==1)throw Error('請選擇移動方向。');
   const siblings=list.flatMap((x,j)=>x.parentId===n.parentId?[j]:[]);
   const j=siblings[siblings.indexOf(i)+a.direction];
   if(j===undefined)throw Error('這個分類已在最前或最後。');
   [list[i],list[j]]=[list[j],list[i]];
  }else throw Error('不支援這個分類操作。');
 }
 s.catalogClasses=list;
}
function editCatalogLinks(s,a){
 checkRev(s,a);
 const part=s.parts.find(p=>p.id===a.id);
 if(!part||!['add','replace','automatic'].includes(a.mode))throw Error('找不到要關聯的料件。');
 if(a.mode==='automatic'){
  if(Object.hasOwn(a,'machineNames')||(a.classIds??[]).length)throw Error('自動分類不能同時指定其他機台。');
  const {classIds,...auto}=part;
  if(Array.isArray(part.inlineMachines))auto.inlineMachines=catalogMachineLabels(s,part);
  s.parts=s.parts.map(x=>x.id===part.id?auto:x);
  return;
 }
 const list=[...catalogClasses(s)], chosen=linkIds(list,a.classIds??[]);
 if(Object.hasOwn(a,'machineNames')){
  if(typeof a.machineNames!=='string'||a.machineNames.length>2000||!list.some(n=>n.id===a.modelId&&n.kind==='model'))
   throw Error('請先選機型，再輸入機台名稱。');
  const names=splitMachineNames(a.machineNames);
  if(names.length>25)throw Error('每次最多輸入 25 台機台。');
  for(const value of names){
   const label=categoryLabel(value);
   let machine=list.find(n=>n.kind==='machine'&&n.parentId===a.modelId&&labelKey(n.label)===labelKey(label));
   if(!machine){
    if(list.length>=1000)throw Error('分類已達上限。');
    machine={id:id(),kind:'machine',parentId:a.modelId,label};list.push(machine);
   }
   chosen.push(machine.id);
  }
 }
 const classIds=linkIds(list,[...(a.mode==='add'?(part.classIds??[]):[]),...chosen]);
 const compatibilityNote=a.compatibilityNote===undefined?part.compatibilityNote:textFor(a.compatibilityNote,500);
 s.catalogClasses=list;
 s.parts=s.parts.map(x=>x.id===part.id?{...x,classIds,...(compatibilityNote===undefined?{}:{compatibilityNote})}:x);
}

// Workbook cells usually carry one machine label, which may have spaces.
// Split only listed separators outside quoted labels; never infer more tools.
export function catalogWorkbookList(value){
 if(typeof value!=='string'||value.length>2000)throw Error('機台或模組清單太長。');
 const values=[];let buf='',quoted=false;
 const push=()=>{if(buf.trim())values.push(buf.trim());buf='';};
 for(let i=0;i<value.length;i++){
  const c=value[i];
  if(c==='"'){
   if(quoted&&value[i+1]==='"'){buf+='"';i++;}
   else quoted=!quoted;
  }else if(!quoted&&/[,，、;；\n\r]/u.test(c))push();
  else buf+=c;
 }
 if(quoted)throw Error('機台或模組清單有未關閉的引號。');
 push();return [...new Set(values)];
}
export function catalogImportMatches(s,values={}){
 const vendor=norm(values.vendor), internal=norm(values.internal);
 if(vendor){
  const exact=s.parts.filter(p=>p.vendor&&norm(p.vendor)===vendor);
  return exact.length?exact:internal?s.parts.filter(p=>!p.vendor&&norm(p.internal)===internal):[];
 }
 return internal?s.parts.filter(p=>norm(p.internal)===internal):[];
}
function importCatalog(s,a){
 checkRev(s,a);
 checkKeys(a,['type','baseRevision','rows','newFields']);
 if(!Array.isArray(a.rows)||!a.rows.length||a.rows.length>150||!Array.isArray(a.newFields)||a.newFields.length>20)
  throw Error('請選擇 1 至 150 筆料件，最多新增 20 個欄位。');
 // Preserve the original on every error, including failures late in a batch.
 const next=structuredClone(s),fields=new Map(),seen=new Set(),seenLines=new Set();
 const allowed=['machineModel','machine','name','vendor','internal','price','compatibilityNote'];
 for(const q of a.newFields){
  checkKeys(q,['key','label']);
  if(!/^new:\d{1,3}$/.test(q.key??'')||fields.has(q.key))throw Error('新增欄位對應不正確。');
  const label=textFor(q.label,30);
  if(!a.rows.some(r=>object(r?.values)&&Object.hasOwn(r.values,q.key)))throw Error('新欄位在這批沒有資料。');
  save(next,{type:'field',scope:'parts',label});
  fields.set(q.key,customFields(next,'parts').at(-1).id);
 }
 const nodes=[...catalogClasses(next)];
 const findOrCreate=(kind,parentId,label)=>{
  label=categoryLabel(label);
  let node=nodes.find(n=>n.kind===kind&&n.parentId===parentId&&labelKey(n.label)===labelKey(label));
  if(node)return node.id;
  if(nodes.length>=1000)throw Error('分類已達上限。');
  node={id:id(),kind,parentId,label,explicitOnly:true};
  checkClass(nodes,node);nodes.push(node);
  return node.id;
 };
 for(const row of a.rows){
  try{
   checkKeys(row,['line','id','values','classIds','classPaths']);
   if(!Number.isSafeInteger(row.line)||row.line<1||row.line>1048576||seenLines.has(row.line))throw Error('列號重複或無效。');
   seenLines.add(row.line);
   const scalar={},custom={};
   const customIds=new Set(customFields(s,'parts').map(f=>f.id));
   checkKeys(row.values,[...allowed,...customIds,...fields.keys()]);
   for(const [k,v] of Object.entries(row.values)){
    const val=textFor(v,k==='machine'?2000:k==='compatibilityNote'||!allowed.includes(k)?500:120);
    if(!val)throw Error('空白不能覆蓋原資料。');
    if(allowed.includes(k))scalar[k]=val;
    else custom[fields.get(k)??k]=val;
   }
   if(!scalar.vendor&&!scalar.internal)throw Error('至少需要一種料號。');
   const candidates=catalogImportMatches(s,scalar);
   const current=row.id?candidates.find(p=>p.id===row.id):null;
   if(row.id&&(!current||seen.has(row.id)))throw Error('原料件不符，或同一料件在 Excel 出現多次。');
   if(!current&&!scalar.vendor&&candidates.length)throw Error('台積料號已有供應料件。請選擇要更新的料件，或填不同的廠商料號再新增。');
   if(current)seen.add(current.id);
   const p={...current,id:current?.id??id()};
   for(const k of ['machineModel','name','vendor','internal','compatibilityNote'])if(Object.hasOwn(scalar,k))p[k]=scalar[k];
   p.vendor??='';p.internal??='';p.machineModel??='';p.name??='';p.machine??='';
   if(scalar.price!==undefined)p.cents=money(scalar.price);
   else p.cents=catalogUnitCents(p);
   if(Object.keys(custom).length)p.custom=customPatch(next,p.custom,custom,'parts');
   if(row.classIds!==undefined&&row.classPaths!==undefined)throw Error('分類只能選一種帶入方式。');
   let selected=[];
   if(row.classIds!==undefined)selected=linkIds(nodes,row.classIds);
   if(row.classPaths!==undefined){
    if(!Array.isArray(row.classPaths)||!row.classPaths.length||row.classPaths.length>35)throw Error('新增分類路徑格式不正確。');
    const sourceMachines=(scalar.machine?catalogWorkbookList(scalar.machine):[]).map(labelKey);
    for(const path of row.classPaths){
     if(!Array.isArray(path)||![2,3].includes(path.length)||!scalar.machineModel||labelKey(path[0])!==labelKey(scalar.machineModel)||
       !sourceMachines.includes(labelKey(path[1])))throw Error('新增的分類需與此列機型和機台相同。');
     const model=findOrCreate('model','',path[0]),machine=findOrCreate('machine',model,path[1]);
     selected.push(path.length===3?findOrCreate('module',machine,path[2]):machine);
    }
   }
   if(selected.length){
    const prior=(current?catalogPathsForPart(s,current):[]).map(path=>path.at(-1).id);
    const ids=[...new Set([...prior,...selected])];
    const parentIds=new Set(ids.flatMap(k=>catalogPathOf(nodes,k).slice(0,-1).map(x=>x.id)));
    p.classIds=linkIds(nodes,ids.filter(k=>!parentIds.has(k)));
   }
   if(scalar.machine||selected.length){
    const imported=scalar.machine?catalogWorkbookList(scalar.machine).map(machineInlineLabel):[];
    const linked=(p.classIds??[]).flatMap(k=>catalogPathOf(nodes,k)).filter(n=>n.kind==='machine').map(n=>n.label);
    const prior=current?catalogMachineLabels(s,current):[];
    const all=[...new Map([...prior,...imported,...linked].map(x=>[labelKey(x),x])).values()];
    if(!all.length||all.length>100)throw Error('每筆料件請保留 1 到 100 台機台。');
    const linkedKeys=new Set(linked.map(labelKey));
    p.inlineMachines=all.filter(x=>!linkedKeys.has(labelKey(x)));
    p.machine=current?.machine||imported[0]||all[0];
   }
   stockValid(next,p,{allowPartial:true});
   next.parts=current?next.parts.map(x=>x.id===p.id?p:x):[...next.parts,p];
  }catch(e){throw Error('第 '+(Number.isSafeInteger(row?.line)?row.line:'?')+' 列：'+e.message);}
 }
 s.parts=next.parts;
 if(next.catalogFields)s.catalogFields=next.catalogFields;
 if(nodes.length||s.catalogClasses)s.catalogClasses=nodes;
}

export function save(s,a,{auditRole='local',boundOrderActor}={}){
 // Capture the current visible labels before a create/remove/restore can alter
 // the legacy projection. The existing ledger transaction persists them.
 const orderTrash=['batch-remove','batch-restore','batch-purge'].includes(a.type)||(a.scope==='orders'&&['row-remove','row-restore','row-purge'].includes(a.type));
 const preserveNumbers=a.type==='create'||orderTrash;
 const priorNumbers=preserveNumbers?Object.fromEntries(orderNumbersFor(s)):null;
 if(orderTrash){
   orderTrashOperation(s,a,auditRole,priorNumbers,boundOrderActor);
 }else if(a.type==='row-purge'&&a.scope==='parts'){
   if(!['owner','local'].includes(auditRole))throw Error('只有管理者可以永久刪除料件。');
   checkKeys(a,['type','scope','id','baseRevision','confirmPermanent']);checkRev(s,a);
   if(a.confirmPermanent!==true)throw Error('請再次確認永久刪除。');
   if(s.parts.some(x=>x.id===a.id)||!(s.removedParts??[]).some(x=>x.record.id===a.id))throw Error('找不到已刪除的料件。');
   s.removedParts=s.removedParts.filter(x=>x.record.id!==a.id);
 }else if(a.type==='catalog-import'){
   importCatalog(s,a);
 }else if(a.type==='catalog-class'){
   editCatalogClass(s,a);
 }else if(a.type==='catalog-links'){
   editCatalogLinks(s,a);
 }else if(a.type==='catalog-machines'){
   editCatalogMachines(s,a);
 }else if(a.type==='part'){
   const p={id:a.id||id(),name:str(a.name),machine:str(a.machine),vendor:str(a.vendor),internal:str(a.internal),cents:money(a.price)};
   if(a.id&&!s.parts.some(x=>x.id===a.id))throw Error('找不到這筆料件。');
   const old=s.parts.find(x=>x.id===p.id);
   if(Array.isArray(old?.inlineMachines)){
    if(p.machine!==old.machine)throw Error('請在機台欄編輯完整機台清單。');
    p.inlineMachines=[...old.inlineMachines];
   }
   stockValid(s,p);
   if(old?.classIds)p.classIds=[...old.classIds];
   if(old?.compatibilityNote!==undefined)p.compatibilityNote=old.compatibilityNote;
   p.machineModel=a.machineModel===undefined?(old?.machineModel??''):textFor(a.machineModel);
   if(Object.hasOwn(a,'classId')&&a.classId)p.classIds=linkIds(catalogClasses(s),[...(p.classIds??[]),a.classId]);
   if(a.custom!=null||old?.custom!=null)p.custom={...archivedValues(s,old,'parts'),...custom(s,{...old?.custom,...a.custom},'parts')};
   s.parts=old?s.parts.map(x=>x.id===p.id?p:x):[...s.parts,p];
 }else if(a.type==='field'){
   const scope=a.scope??'orders';
   if(!['orders','parts'].includes(scope))throw Error('找不到欄位的分類。');
   const label=str(a.label,30),list=customFields(s,scope);
   if(!label||list.length>=20)throw Error('欄位名稱不能空白、重複，最多 20 個自訂欄位。');
   const reserved=scope==='orders'?['mr','po']:[];
   if([...baseFor(scope).map(x=>x[1]),...reserved,...layout(s,scope).map(x=>x.label)].map(labelKey).includes(labelKey(label)))throw Error('欄位名稱重複，請使用其他名稱。');
   if(scope==='parts')s.catalogFields=[...list,{id:id(),label}];
   else s.fields.push({id:id(),label});
 }else if(a.type==='field-order'){
   if(s.columnLayout)throw Error('另一個人已調整欄位，請重新載入再排序。');
   const ids=s.fields.map(f=>f.id), matches=(a,b)=>Array.isArray(a)&&a.length===b.length&&a.every((v,i)=>v===b[i]);
   if(!matches(a.expected,ids))throw Error('另一個人已調整欄位，請重新載入再排序。');
   if(!Array.isArray(a.order)||a.order.length!==ids.length||new Set(a.order).size!==ids.length||a.order.some(x=>!ids.includes(x)))
     throw Error('無法儲存欄位排序，請重新開啟。');
   const existing=new Map(s.fields.map(f=>[f.id,f]));
   s.fields=a.order.map(x=>existing.get(x));
 }else if(a.type==='column-layout'){
   const scope=a.scope??'orders';
   if(!['orders','parts'].includes(scope))throw Error('找不到欄位的分類。');
   const current=layout(s,scope),ids=new Set(current.map(c=>c.id));
   if(!same(a.expected,current))throw Error('另一個人已調整欄位，請重新載入再編輯。');
   if(!Array.isArray(a.columns)||a.columns.length!==ids.size||new Set(a.columns.map(x=>x?.id)).size!==ids.size||
      a.columns.some(x=>!ids.has(x?.id)))throw Error('欄位不完整或重複，請重新開啟。');
   const next=a.columns.map(x=>({id:x.id,label:typeof x.label==='string'?x.label.trim():''}));
   if(next.some(x=>!x.label||x.label.length>30)||new Set(next.map(x=>labelKey(x.label))).size!==next.length)
     throw Error('欄位名稱必須為 1 到 30 字，且不能重複。');
   if(scope==='parts')s.catalogLayout=next;else s.columnLayout=next;
 }else if(a.type==='edit-row'){
   editOrderRow(s,a);
 }else if(a.type==='edit-catalog-row'){
   editCatalogRow(s,a);
 }else if(a.type==='row-remove'||a.type==='row-restore'){
   trashRow(s,a);
 }else if(a.type==='field-remove'||a.type==='field-restore'){
   trashField(s,a);
 }else if(a.type==='column-visibility'){
   setVisibility(s,a);
 }else if(a.type==='create'){
   if(!Array.isArray(a.rows)||!a.rows.length||a.rows.length>30)throw Error('請新增 1 至 30 筆料件。');
   const now=new Date().toISOString();
   const append=Object.hasOwn(a,'batchId');
   if(append&&(typeof a.batchId!=='string'||!s.orders.some(o=>orderGroupId(o)===a.batchId)))throw Error('找不到要加列的訂單。');
   const batchId=append?a.batchId:id();
   const prior=append?orderBatches(s).find(g=>g.id===batchId):null;
   const batchOpenedAt=append?prior.openedAt:now;
   const batchNote=append?prior.note:(a.batchNote===undefined?'':textFor(a.batchNote,300));
   const rows=a.rows.map(v=>{
    const p=s.parts.find(x=>x.id===v.partId);
    if(!p)throw Error('找不到料號，請先加入料號庫。');
    if(Object.hasOwn(v,'key')&&!matchesPartKey(p,v.key))throw Error('選定的供應料件與輸入料號不符，請重新選擇。');
    if(Object.hasOwn(v,'offerRevision')&&(v.offerRevision?.cents!==p.cents||v.offerRevision?.machine!==p.machine||v.offerRevision?.vendor!==p.vendor||v.offerRevision?.internal!==p.internal||v.offerRevision?.name!==p.name))
      throw Error('另一個人已更新這筆供應料件，請重新載入並確認價格。');
    const qty=qtyFor(v.qty), machine=str(v.machine)||purchaseDefaultMachine(p);
    if(!machine)throw Error('這筆料件未設定預設機台，請填這張訂單的機台。');
    const name=p.name||(typeof v.orderName==='string'?textFor(v.orderName):'');
    if(!name)throw Error('料號庫還沒有品名，請填這張訂單的品名。');
    let unitCents=catalogUnitCents(p);
    if(unitCents===null){
     if(v.orderPrice===undefined||v.orderPrice===null||String(v.orderPrice).trim()==='')throw Error('料號庫還沒有單價，請填這張訂單的實際單價。');
     unitCents=priceFor(v.orderPrice);
    }
    return {id:id(),batchId,batchOpenedAt,batchNote,version:1,createdAt:now,updatedAt:now,partId:p.id,machineModel:v.machineModel===undefined?'':textFor(v.machineModel),machine,
      name,vendor:p.vendor,internal:p.internal,qty,unitCents,totalCents:totalFor(qty,unitCents),...details(s,v)};
   });
   setOrders(s,[...rows.reverse(),...s.orders]);
 }else if(a.type==='material-import'){
   if(!Array.isArray(a.rows)||!a.rows.length||a.rows.length>150)throw Error('匯入資料須為 1 至 150 筆訂單。');
   const index=new Map(s.orders.map((o,i)=>[o.id,i]));
   const scoped=Object.hasOwn(a,'batchId');
   if(scoped&&(typeof a.batchId!=='string'||!s.orders.some(o=>orderGroupId(o)===a.batchId)))throw Error('找不到指定批次的訂單。');
   const changes=new Map();
   const customIds=new Set(s.fields.map(f=>f.id));
   const now=new Date().toISOString();
   for(const row of a.rows){
    if(!row||typeof row!=='object'||!index.has(row.id))throw Error('匯入時找不到原訂單。');
    const i=index.get(row.id), o=s.orders[i];
    if(scoped&&orderGroupId(o)!==a.batchId)throw Error('匯入資料不在指定批次內。');
    if(changes.has(i))throw Error('同一筆訂單不得重複匯入。');
    if(o.version!==row.version)throw Error('訂單版本已變更，請重新整理再匯入。');
    if(!matchesPartKey(o,row.part))
      throw Error('匯入料號與原訂單不符。');
    if(!row.updates||typeof row.updates!=='object'||Array.isArray(row.updates))throw Error('匯入欄位格式不正確。');
    const next={...o,custom:{...o.custom},version:o.version+1,updatedAt:now};
    let differs=false;
    for(const [f,v] of Object.entries(row.updates)){
     const cid=f.startsWith('custom:')?f.slice(7):null;
     if((cid&&!customIds.has(cid))||(!cid&&!['mr','po','eta'].includes(f)))throw Error('不允許匯入這個欄位。');
     if(typeof v!=='string'||!v.trim()||v.trim().length>(cid?500:120))throw Error('匯入欄位內容不正確。');
     const val=f==='eta'?date(v):v.trim();
     const old=cid?o.custom?.[cid]:o[f];
     if(old&&old!==val)throw Error('不會覆蓋既有欄位，請重新確認。');
     if(old!==val)differs=true;
     if(cid)next.custom[cid]=val;else next[f]=val;
    }
    if(!differs)throw Error('沒有要補的新值。');
    changes.set(i,next);
   }
   s.orders=s.orders.map((o,i)=>changes.get(i)??o);
 }else if(a.type==='batch-note'){
   checkKeys(a,['type','batchId','baseRevision','note']);checkRev(s,a);
   const group=orderBatches(s).find(g=>g.id===a.batchId);
   if(!group)throw Error('找不到這張訂單。');
   const note=textFor(a.note,300),now=new Date().toISOString();
   const update=o=>orderGroupId(o)===group.id&&o.batchNote!==note?{...o,batchNote:note,version:o.version+1,updatedAt:now}:o;
   setOrders(s,s.orders.map(update));
   if(Array.isArray(s.removedOrders))s.removedOrders=s.removedOrders.map(entry=>{const record=update(entry.record);return record===entry.record?entry:{...entry,record};});
 }else if(a.type==='edit'){
   const i=s.orders.findIndex(x=>x.id===a.id);
   if(i<0)throw Error('找不到這筆訂單。');
   const o=s.orders[i];
   if(o.version!==a.version)throw Error('另一個人已更新這筆訂單，請重新載入再編輯。');
   const d=details(s,a);d.custom={...archivedValues(s,o),...d.custom};
   s.orders[i]={...o,...d,updatedAt:new Date().toISOString(),version:o.version+1};
 }else throw Error('不支援這個操作。');
 if(priorNumbers)s.orderNumbers=Object.fromEntries(orderNumbersFor({...s,orderNumbers:priorNumbers}));
 s.revision++;
 return s;
}
