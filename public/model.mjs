const str=(v,max=120)=>String(v??'').trim().slice(0,max);
const norm=v=>str(v).normalize('NFKC').toUpperCase();
const id=()=>globalThis.crypto.randomUUID();
const BASE=Object.freeze(Object.fromEntries([
 ['machine','機台'],['name','品名'],['vendor','廠商料號'],['internal','台積料號'],
 ['qty','數量'],['unitCents','單價'],['totalCents','總價'],['eta','預計交期'],
 ['mr','MR 單號'],['po','PO 單號'],['received','已到料']
]));
const labelKey=v=>norm(v).replace(/\s+/g,'');
const CATALOG=['machine','name','vendor','internal','unitCents'];
export const customFields=(s,scope='orders')=>scope==='parts'?(s.catalogFields??[]):s.fields;
const baseFor=scope=>scope==='parts'?CATALOG.map(k=>[k,BASE[k]]):Object.entries(BASE);
export function layout(s,scope='orders'){
 const fallback=new Map([...baseFor(scope),...customFields(s,scope).map(f=>[f.id,f.label])]);
 const result=[];
 for(const c of (scope==='parts'?s.catalogLayout:s.columnLayout)??[]){
  if(!fallback.has(c.id))continue;
  result.push({id:c.id,label:c.label});fallback.delete(c.id);
 }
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
export function save(s,a){
 if(a.type==='part'){
   const p={id:a.id||id(),name:str(a.name),machine:str(a.machine),vendor:str(a.vendor),internal:str(a.internal),cents:money(a.price)};
   if(!p.name||!p.machine||(!p.vendor&&!p.internal))throw Error('請填品名、機台及至少一種料號。');
   if(a.id&&!s.parts.some(x=>x.id===a.id))throw Error('找不到這筆料件。');
   if(p.vendor&&s.parts.some(x=>x.id!==p.id&&x.vendor&&norm(x.vendor)===norm(p.vendor)))
     throw Error('廠商料號重複，請編輯既有料件。');
   if(!p.vendor&&s.parts.some(x=>x.id!==p.id&&!x.vendor&&norm(x.internal)===norm(p.internal)))
     throw Error('此台積料號已有未填廠商料號的資料；要增加供應料件請填不同的廠商料號。');
   const old=s.parts.find(x=>x.id===p.id);
   if(a.custom!=null||old?.custom!=null)p.custom=custom(s,{...old?.custom,...a.custom},'parts');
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
 }else if(a.type==='create'){
   if(!Array.isArray(a.rows)||!a.rows.length||a.rows.length>30)throw Error('請新增 1 至 30 筆料件。');
   const now=new Date().toISOString();
   const rows=a.rows.map(v=>{
    const p=s.parts.find(x=>x.id===v.partId);
    if(!p)throw Error('找不到料號，請先加入料號庫。');
    if(Object.hasOwn(v,'key')&&!matchesPartKey(p,v.key))throw Error('選定的供應料件與輸入料號不符，請重新選擇。');
    if(Object.hasOwn(v,'offerRevision')&&(v.offerRevision?.cents!==p.cents||v.offerRevision?.machine!==p.machine||v.offerRevision?.vendor!==p.vendor||v.offerRevision?.internal!==p.internal||v.offerRevision?.name!==p.name))
      throw Error('另一個人已更新這筆供應料件，請重新載入並確認價格。');
    const qty=Number(v.qty);
    if(!/^\d{1,6}$/.test(String(v.qty))||!Number.isSafeInteger(qty)||qty<1)throw Error('數量須為 1 到 999999 的整數。');
    const order={id:id(),version:1,createdAt:now,updatedAt:now,partId:p.id,machine:str(v.machine)||p.machine,
      name:p.name,vendor:p.vendor,internal:p.internal,qty,unitCents:p.cents,totalCents:p.cents*qty,...details(s,v)};
    // The number of cents must stay exact even for extreme quantity and price.
    if(!Number.isSafeInteger(order.totalCents)||order.totalCents>1e14)throw Error('訂單金額超過可精確處理的範圍。');
    return order;
   });
   s.orders.unshift(...rows.reverse());
 }else if(a.type==='material-import'){
   if(!Array.isArray(a.rows)||!a.rows.length||a.rows.length>150)throw Error('匯入資料須為 1 至 150 筆訂單。');
   const index=new Map(s.orders.map((o,i)=>[o.id,i]));
   const changes=new Map();
   const customIds=new Set(s.fields.map(f=>f.id));
   const now=new Date().toISOString();
   for(const row of a.rows){
    if(!row||typeof row!=='object'||!index.has(row.id))throw Error('匯入時找不到原訂單。');
    const i=index.get(row.id), o=s.orders[i];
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
 }else if(a.type==='edit'){
   const i=s.orders.findIndex(x=>x.id===a.id);
   if(i<0)throw Error('找不到這筆訂單。');
   const o=s.orders[i];
   if(o.version!==a.version)throw Error('另一個人已更新這筆訂單，請重新載入再編輯。');
   s.orders[i]={...o,...details(s,a),updatedAt:new Date().toISOString(),version:o.version+1};
 }else throw Error('不支援這個操作。');
 s.revision++;
 return s;
}
