const str=(v,max=120)=>String(v??'').trim().slice(0,max);
const norm=v=>str(v).normalize('NFKC').toUpperCase();
const id=()=>globalThis.crypto.randomUUID();
export const lookup=(s,key)=>s.parts.find(p=>norm(key)&&[p.vendor,p.internal].some(n=>norm(n)===norm(key)));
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
const custom=(s,v)=>Object.fromEntries(s.fields.map(f=>[f.id,str(v?.[f.id],500)]));
const details=(s,v)=>({eta:date(v.eta),mr:str(v.mr),po:str(v.po),received:v.received===true,custom:custom(s,v.custom)});
export function save(s,a){
 if(a.type==='part'){
   const p={id:a.id||id(),name:str(a.name),machine:str(a.machine),vendor:str(a.vendor),internal:str(a.internal),cents:money(a.price)};
   if(!p.name||!p.machine||(!p.vendor&&!p.internal))throw Error('請填品名、機台及至少一種料號。');
   if(a.id&&!s.parts.some(x=>x.id===a.id))throw Error('找不到這筆料件。');
   if(s.parts.some(x=>x.id!==p.id&&[x.vendor,x.internal].some(n=>norm(n)&&[p.vendor,p.internal].some(k=>norm(k)===norm(n)))))throw Error('料號重複，請編輯既有料件。');
   s.parts=[...s.parts.filter(x=>x.id!==p.id),p];
 }else if(a.type==='field'){
   const label=str(a.label,30);
   if(!label||s.fields.length>=20||s.fields.some(f=>norm(f.label)===norm(label)))throw Error('欄位名稱不能空白、重複，最多 20 個自訂欄位。');
   if(['機台','品名','廠商料號','台積料號','數量','單價','總價','預計交期','已到料','mr','mr單號','po','po單號'].map(norm).includes(norm(label)))throw Error('這是現有欄位名稱。');
   s.fields.push({id:id(),label});
 }else if(a.type==='field-order'){
   const ids=s.fields.map(f=>f.id), matches=(a,b)=>Array.isArray(a)&&a.length===b.length&&a.every((v,i)=>v===b[i]);
   if(!matches(a.expected,ids))throw Error('另一個人已調整欄位，請重新載入再排序。');
   if(!Array.isArray(a.order)||a.order.length!==ids.length||new Set(a.order).size!==ids.length||a.order.some(x=>!ids.includes(x)))
     throw Error('無法儲存欄位排序，請重新開啟。');
   const existing=new Map(s.fields.map(f=>[f.id,f]));
   s.fields=a.order.map(x=>existing.get(x));
 }else if(a.type==='create'){
   if(!Array.isArray(a.rows)||!a.rows.length||a.rows.length>30)throw Error('請新增 1 至 30 筆料件。');
   const now=new Date().toISOString();
   const rows=a.rows.map(v=>{
    const p=s.parts.find(x=>x.id===v.partId);
    if(!p)throw Error('找不到料號，請先加入料號庫。');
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
    if(typeof row.part!=='string'||!row.part.trim()||row.part.trim().length>120||![o.vendor,o.internal].some(p=>norm(p)===norm(row.part)))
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
