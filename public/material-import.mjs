import {matchesPartKey,orderGroupId} from './model.mjs';
const key = (x) => String(x??'').trim().normalize('NFKC').toUpperCase();
const label = (x) => key(x).replace(/[\s_()\-./：:]+/g,'');
const aliases = {
 part:['料號','台積料號','廠商料號','零件料號','料件料號','物料編號','物料號','PART NUMBER','PART NO','PN','MATERIAL NUMBER'],
 name:['品名','料件名稱','物料名稱','ITEM NAME','品名規格','DESCRIPTION'],
 mr:['MR','MR NO','MR NUMBER','MR單號','MR號碼','領料單號','MR編號'],
 po:['PO','PO NO','PO NUMBER','PO單號','PO號碼','採購單號','PO編號'],
 eta:['交期','預計交期','預計到料日','預計到貨日','ETA','EXPECTED DELIVERY DATE']
};
export const MAX_IMPORT_ROWS=150;
export function chooseHeader(rows,fields=[]){
 const defs={...aliases,...Object.fromEntries(fields.map(f=>['custom:'+f.id,[f.label,f.alias].filter(Boolean)]))};
 let best={row:0,score:-1,mapping:{}};
 for(const [row,r] of rows.slice(0,25).entries()){
  const mapping={};
  for(const [dest,names] of Object.entries(defs)){
   const hits=r.cells.flatMap((cell,i)=>typeof cell==='string'&&names.some(n=>label(n)===label(cell))?[i]:[]);
   if(hits.length===1)mapping[dest]=hits[0];
   else if(dest==='part') {
    const preferred=hits.filter(i=>['料號','物料編號','物料號','PARTNUMBER','PARTNO','PN','MATERIALNUMBER'].includes(label(r.cells[i])));
    if(preferred.length===1)mapping[dest]=preferred[0];
   }
  }
  const score=(mapping.part!==undefined?5:0)+Object.keys(mapping).length;
  if(score>best.score)best={row,score,mapping};
 }
 return best;
}
function value(cell,dest){
 if(dest==='eta'&&cell?.isoDate)return {value:cell.isoDate,ignored:false};
 if(cell&&typeof cell==='object')return {value:'',ignored:true};
 return {value:String(cell??'').trim(),ignored:false};
}
export function previewRows(rows,mapping,orders,batchId=''){
 const eligible=batchId?orders.filter(o=>orderGroupId(o)===batchId):orders;
 return rows.slice(0,MAX_IMPORT_ROWS).map(r=>{
  const part=value(r.cells[mapping.part]);
  const name=value(r.cells[mapping.name]);
  const pairs=Object.entries(mapping).filter(([k])=>k!=='part'&&k!=='name').map(([k,v])=>[k,value(r.cells[v],k)]);
  const values=Object.fromEntries(pairs.map(([k,v])=>[k,v.value]));
  const candidates=[];
  const k=key(part.value);
  if(k&&part.value.length<=120)for(const o of eligible)if(matchesPartKey(o,part.value)){
   candidates.push(o);if(candidates.length>100)break;
  }
  const many=candidates.length>100;
  return {line:r.line,part:part.value,name:name.value,values,candidates:many?[]:candidates,many,orderId:candidates.length===1?candidates[0].id:'',
   ignored:part.ignored||pairs.some(([,v])=>v.ignored)};
 });
}
export function propose(row,id){
 const order=row.candidates.find(o=>o.id===id);
 if(!order)return {error:'請選擇對應訂單。'};
 const updates={};
 for(const [f,v] of Object.entries(row.values)){
  const val=v.trim();if(!val)continue;
  if(val.length>(f.startsWith('custom:')?500:120))return {error:'欄位內容過長。'};
  if(f==='eta'){
   const dt=new Date(val+'T00:00:00Z');
   if(!/^\d{4}-\d{2}-\d{2}$/.test(val)||!Number.isFinite(+dt)||dt.toISOString().slice(0,10)!==val)return {error:'交期請用 YYYY-MM-DD。'};
  }
  const current=f.startsWith('custom:')?order.custom?.[f.slice(7)]:order[f];
  if(current&&current!==val)return {error:'既有值不同，不會覆蓋；可清空這個預覽欄位後再儲存。'};
  if(current!==val)updates[f]=val;
 }
 return Object.keys(updates).length?{id:order.id,version:order.version,part:row.part,updates}:{error:'沒有要補的新值。'};
}
