import {lookupOffers,layout,customFields} from './model.mjs';
import {sharingGate} from './sharing.mjs';
let state,draft=null,busy=false;
const $=id=>document.getElementById(id);
const esc=v=>String(v??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
const fmt=n=>Number(n/100).toLocaleString('zh-TW',{maximumFractionDigits:2,minimumFractionDigits:2});
const input=(label,name,val='',attrs='')=>'<label>'+esc(label)+'<input name="'+name+'" value="'+esc(val)+'" '+attrs+'></label>';
const label=(id,scope='orders')=>layout(state,scope).find(c=>c.id===id)?.label??'';
const fields=(map,custom={},scope='orders')=>layout(state,scope).map(c=>{
 if(Object.hasOwn(map,c.id))return map[c.id](c.label);
 if(custom!==null&&customFields(state,scope).some(f=>f.id===c.id))return input(c.label,'custom-'+c.id,custom[c.id],'maxlength="500"');
 return '';
}).join('');
const detailInputs=o=>({
 eta:l=>input(l,'eta',o.eta,'type="date"'),
 mr:l=>input(l,'mr',o.mr,'maxlength="120"'),
 po:l=>input(l,'po',o.po,'maxlength="120"')
});
const details=(o={})=>fields(detailInputs(o),o.custom??{});
const arrived=(l,o,form=false)=>'<label class="check"><input type="checkbox" '+(form?'name="received"':'data-arrival="'+o.id+'"')+
 (o.received?' checked':'')+' aria-label="'+esc(l)+'">'+(form?' '+esc(l):'<span>'+(o.received?'是':'否')+'</span>')+'</label>';
function rowCells(row,order,columns){
 const builtin={machine:row.machine,name:row.name,vendor:row.vendor,internal:row.internal,unitCents:'NT$ '+fmt(order?row.unitCents:row.cents)};
 if(order)Object.assign(builtin,{qty:row.qty,totalCents:'NT$ '+fmt(row.totalCents),eta:row.eta||'未確認',mr:row.mr,po:row.po,received:true});
 return columns.map(c=>'<td data-column-value="'+esc(c.id)+'">'+(c.id==='received'?arrived(c.label,row):
  esc(Object.hasOwn(builtin,c.id)?builtin[c.id]||'—':row.custom?.[c.id]||'—'))+'</td>').join('');
}
function table(rows,scope){
 const order=scope==='orders',columns=layout(state,scope),title=order?'料件訂單清單':'料號庫清單';
 const header=columns.map(c=>'<th scope="col" data-column-head="'+esc(c.id)+'">'+esc(c.label)+'</th>').join('');
 return '<div class="table-wrap" role="region" aria-label="'+title+'（可水平捲動）" tabindex="0"><table aria-label="'+title+'"><thead><tr>'+
 header+'<th scope="col">操作</th></tr></thead><tbody>'+rows.map(row=>'<tr '+(order?'data-order-id':'data-part-id')+
 '="'+esc(row.id)+'"'+(row.received?' class="received"':'')+'>'+rowCells(row,order,columns)+'<td class="row-actions">'+
 (order?'<button data-edit="'+row.id+'">編輯追蹤</button>':'<button data-part-edit="'+row.id+'">編輯料件</button> <button class="primary" data-use="'+row.id+'">帶入訂單</button>')+
 '</td></tr>').join('')+'</tbody></table></div>';
}
const msg=(text,error=false)=>{const x=$('message');x.textContent=text;x.hidden=!text;x.className=error?'error':'notice';};
function fail(text){const x=$('form-error');x.textContent=text;x.hidden=false;}
function open(title,body){$('dialog-title').textContent=title;$('dialog-body').innerHTML=body;$('form-error').hidden=true;if(!$('editor').open)$('editor').showModal();}
function close(){if(!busy){draft=null;$('editor').close();}}
$('close-dialog').onclick=close;
$('editor').addEventListener('cancel',e=>{if(busy)e.preventDefault();else draft=null;});
function tab(id){for(const b of document.querySelectorAll('[data-tab]'))b.setAttribute('aria-pressed',String(b.dataset.tab===id));
 for(const k of ['orders','parts'])$(k+'-pane').hidden=k!==id;
}
document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>tab(b.dataset.tab));
function matching(x,q){return !q||x.join(' ').toUpperCase().includes(q.trim().toUpperCase());}
function render(){
 const openCount=state.orders.filter(o=>!o.received).length;
 $('counts').innerHTML=[['訂單筆數',state.orders.length],['待到料',openCount],['已到料',state.orders.length-openCount],['料號庫',state.parts.length]].map(([k,v])=>'<div><span>'+k+'</span><strong>'+v+'</strong></div>').join('');
 $('machine-list').innerHTML=[...new Set(state.parts.map(p=>p.machine).concat(state.orders.map(o=>o.machine)))].map(x=>'<option value="'+esc(x)+'">').join('');
 const codes=new Map();
 for(const p of state.parts)for(const k of ['vendor','internal'])if(p[k]){
  const key=p[k].trim().normalize('NFKC').toUpperCase();
  const entry=codes.get(key)??{code:p[k],names:new Set(),parts:new Set()};
  entry.names.add(label(k));entry.parts.add(p);codes.set(key,entry);
 }
 $('part-list').innerHTML=[...codes.values()].map(x=>'<option value="'+esc(x.code)+'">'+esc([...x.names].join('／')+'：'+(x.parts.size===1?[...x.parts][0].name:x.parts.size+' 筆可選料件'))+'</option>').join('');
 const os=state.orders.filter(o=>matching([o.name,o.machine,o.vendor,o.internal,o.mr,o.po,...Object.values(o.custom??{})],$('search').value)&&($('filter').value==='all'||o.received===($('filter').value==='received')));
 $('orders').innerHTML=os.length?table(os,'orders'):'<div class="empty">沒有符合的訂單。用「新增訂單」開始記錄。</div>';
 const ps=state.parts.filter(p=>matching([p.name,p.machine,p.vendor,p.internal,...Object.values(p.custom??{})],$('part-search').value));
 $('parts').innerHTML=ps.length?table(ps,'parts'):'<div class="empty">找不到符合的料件。</div>';
}
async function refresh(){const r=await fetch('/api/state');if(!r.ok)throw Error('無法讀取訂單。');state=await r.json();render();}
async function mutate(a,then){
 if(busy)return; busy=true;
 const locked=[...document.querySelectorAll('input[data-arrival]:not(:disabled), #editor button:not(:disabled)')];
 locked.forEach(el=>el.disabled=true);
 try{
  const r=await fetch('/api/state',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(a)});
  const out=await r.json();if(!r.ok)throw Error(out.error||'儲存失敗。');
  state=out;render();busy=false;then?.();
 }catch(e){if($('editor').open)fail(e.message);else {msg(e.message,true);await refresh().catch(()=>{});}}
 finally{busy=false;locked.forEach(el=>el.disabled=false);}
}
function values(form,scope='orders'){
 const o=Object.fromEntries(new FormData(form));
 o.custom=Object.fromEntries(customFields(state,scope).map(f=>[f.id,o['custom-'+f.id]||'']));return o;
}
const controls=(label)=>'<div class="form-actions"><button type="submit" class="primary">'+label+'</button></div>';
function partForm(p={}){
 open(p.id?'編輯料件':'新增料件','<form id="part-form"><div class="form-grid">'+
 fields({
 machine:l=>input(l+'（可自行輸入）','machine',p.machine,'list="machine-list" required maxlength="120"'),
 name:l=>input(l,'name',p.name,'required maxlength="120"'),
 vendor:l=>input(l,'vendor',p.vendor,'maxlength="120"'),
 internal:l=>input(l,'internal',p.internal,'maxlength="120"'),
 unitCents:l=>input(l+'（NT$）','price',p.cents==null?'':(p.cents/100).toFixed(2),'inputmode="decimal" required')
 },p.custom??{},'parts')+'</div><p class="hint">兩種料號至少填一種。同一台積料號有多個供應料件時，每個廠商料號新增一筆、各填單價與預設機台。改價不會改到舊訂單。</p>'+controls('儲存料件')+'</form>');
 const baseRevision=state.revision; $('part-form').onsubmit=e=>{e.preventDefault();mutate({type:'part',id:p.id,baseRevision,...values(e.target,'parts')},()=>{close();msg('料件已儲存。');});};
}
function editForm(o){
 open('編輯到料追蹤','<form id="edit-form"><p class="hint">'+esc(o.name)+' · '+esc(o.machine)+'</p><div class="form-grid">'+fields({...detailInputs(o),received:l=>arrived(l,o,true)},o.custom??{})+'</div>'+controls('儲存變更')+'</form>');
 $('edit-form').onsubmit=e=>{e.preventDefault();const v=values(e.target);mutate({...v,type:'edit',id:o.id,version:o.version,received:v.received==='on'},()=>{close();msg('訂單已更新。');});};
}
const blank=(p)=>({key:p?.vendor||p?.internal||'',offerId:p?.id||'',machine:p?.machine||'',qty:'1',custom:{},eta:'',mr:'',po:''});
function begin(p){draft=[blank(p)];orderForm();}
function selectedOffer(r,offers=lookupOffers(state,r.key)){
 return offers.length===1?offers[0]:offers.find(o=>o.id===r.offerId);
}
function sum(r,p=selectedOffer(r)){const n=Number(r.qty),c=p?.cents*n;return p&&/^\d{1,6}$/.test(r.qty)&&n>0&&Number.isSafeInteger(c)&&c<=1e14?c:0;}
function linePreview(i){
 const r=draft[i], offers=lookupOffers(state,r.key),p=selectedOffer(r,offers),fs=$('editor').querySelector('[data-row="'+i+'"]');
 const box=fs.querySelector('.offer-picker'), option=box.querySelector('select');
 box.hidden=offers.length<2;option.disabled=offers.length<2;
 if(!box.hidden){
  const signature=offers.map(o=>o.id).join(',');
  if(option.dataset.options!==signature){
   option.replaceChildren(new Option('請選擇，不會自動下單',''));
   for(const o of offers)option.append(new Option([label('vendor')+' '+(o.vendor||'未填'),label('internal')+' '+(o.internal||'未填'),o.name,'NT$ '+fmt(o.cents),o.machine].join('｜'),o.id));
   option.dataset.options=signature;
  }
  option.value=r.offerId;
 }
 fs.querySelector('.match').textContent=p?p.name+' · NT$ '+fmt(p.cents):offers.length>1?'這個料號對應多筆供應料件；請選一筆。':r.key.trim()?'找不到相符料號，請先到料號庫新增。':'可輸入'+label('vendor')+'或'+label('internal')+'。';
 const codes=fs.querySelector('.matched-codes');codes.replaceChildren();
 if(p)for(const c of layout(state).filter(c=>['vendor','internal'].includes(c.id))){
  const span=document.createElement('span');span.textContent=c.label+'：'+(p[c.id]||'—');codes.append(span);
 }
 fs.querySelector('.subtotal').textContent='這筆小計：NT$ '+fmt(sum(r,p));
 $('batch-total').textContent='合計：NT$ '+fmt(draft.reduce((n,v)=>n+sum(v),0));
}
function orderForm(){
 open('新增訂單','<form id="order-form"><p class="hint">先輸入任一料號，就會帶出品名、單價和預設機台。交期、MR、PO 都可稍後補。</p>'+
 draft.map((r,i)=>'<fieldset data-row="'+i+'"><legend>料件 '+(i+1)+'</legend><div class="form-grid">'+input('料號','key',r.key,'list="part-list" required maxlength="120"')+
 fields({machine:l=>input(l+'（可改）','machine',r.machine,'list="machine-list" maxlength="120"'),
 qty:l=>input(l,'qty',r.qty,'type="number" min="1" max="999999" step="1" required')},null)+'</div><p class="match"></p><label class="offer-picker" hidden>選擇供應料件<select name="offerId" aria-label="選擇供應料件"></select></label><div class="matched-codes"></div><details '+(r.eta||r.mr||r.po||Object.values(r.custom).some(Boolean)?'open':'')+'><summary>更多欄位</summary><div class="form-grid">'+details(r)+'</div></details>'+
 '<div class="item-foot"><span class="subtotal"></span>'+(draft.length>1?'<button type="button" data-remove="'+i+'">移除這列</button>':'')+'</div></fieldset>').join('')+
 '<div class="form-actions"><button type="button" id="add-row">＋ 新增一列</button><output id="batch-total"></output><button type="submit" class="primary">儲存訂單</button></div></form>');
 draft.forEach((_,i)=>linePreview(i));
 $('order-form').oninput=e=>{
  const fs=e.target.closest('[data-row]');if(!fs||!e.target.name)return;
  const i=Number(fs.dataset.row),r=draft[i],k=e.target.name;
  if(k==='key'||k==='offerId'){
   if(k==='key'){
    if(r.key.trim().normalize('NFKC').toUpperCase()!==e.target.value.trim().normalize('NFKC').toUpperCase())r.offerId='';
    r.key=e.target.value;
   }else r.offerId=e.target.value;
   const p=selectedOffer(r);
   if(!r.machineOverride){r.machine=p?.machine||'';fs.querySelector('[name="machine"]').value=r.machine;}
  }else if(k.startsWith('custom-'))r.custom[k.slice(7)]=e.target.value;
  else {r[k]=e.target.value;if(k==='machine')r.machineOverride=!!r.machine.trim();}
  linePreview(i);
 };
 $('order-form').onchange=e=>{if(e.target.name==='offerId')$('order-form').oninput(e);};
 $('add-row').onclick=()=>{if(draft.length>=30){fail('一次最多新增 30 列。');return;}draft.push(blank());orderForm();$('editor').querySelector('[data-row="'+(draft.length-1)+'"] input').focus();};
 $('order-form').querySelectorAll('[data-remove]').forEach(b=>b.onclick=()=>{draft.splice(Number(b.dataset.remove),1);orderForm();});
 $('order-form').onsubmit=e=>{
  e.preventDefault();
  const rows=[];
  for(const [i,r] of draft.entries()){
   const offers=lookupOffers(state,r.key),p=selectedOffer(r,offers);
   if(!p)return fail('第 '+(i+1)+' 列：'+(offers.length?'請選擇供應料件再儲存。':'料號還未對應，請確認或先新增料件。'));
   rows.push({...r,partId:p.id,offerRevision:{cents:p.cents,machine:p.machine,vendor:p.vendor,internal:p.internal,name:p.name}});
  }
  mutate({type:'create',rows},()=>{close();tab('orders');msg('已新增 '+rows.length+' 筆訂單。');});
 };
}
$('new-top').onclick=()=>state&&begin();
$('part-button').onclick=()=>state&&partForm();
function fieldManager(scope='orders'){
 const expected=layout(state,scope),next=expected.map(c=>({...c}));let dragging;
 open(scope==='parts'?'料號庫欄位設定':'訂單欄位設定','<p class="hint">拖曳把手或按上移／下移。名稱和順序只改顯示，不會改動料號、機台或原有資料。</p>'+
 '<form id="layout-form"><ol id="layout-rows" class="field-order full-layout"></ol>'+
 '<div class="form-actions"><span id="layout-status" class="hint" aria-live="polite"></span><button id="save-layout" type="submit" class="primary">儲存欄位設定</button></div></form>'+
 '<form id="field-form">'+input('新欄位名稱','label','','required maxlength="30" placeholder="例如：請購人"')+controls('加入欄位')+'</form>');
 const list=$('layout-rows');
 const isDirty=()=>JSON.stringify(expected)!==JSON.stringify(next);
 const sync=()=>{
  $('save-layout').disabled=!isDirty();
  $('field-form').querySelector('button').disabled=isDirty();
 };
 function move(from,to,focusStep){
  if(from<0||to<0||from===to||to>=next.length)return;
  const [c]=next.splice(from,1);next.splice(to,0,c);
  draw();$('layout-status').textContent=c.label+'，第 '+(to+1)+' 順位，尚未儲存。';
  if(focusStep){
   const row=list.children[to];
   (row.querySelector('[data-step="'+focusStep+'"]:not(:disabled)')??row.querySelector('button:not(:disabled)'))?.focus();
  }
 }
 function draw(){
  list.innerHTML=next.map((c,i)=>'<li data-layout-at="'+i+'" data-layout-id="'+esc(c.id)+'">'+
  '<span class="drag-handle" draggable="true" aria-hidden="true" title="拖曳排序">⠿</span>'+
  '<label class="layout-name"><span class="sr-only">欄位名稱 '+(i+1)+'</span><input data-layout-name value="'+esc(c.label)+'" required maxlength="30"></label>'+
  '<div class="move-buttons"><button type="button" data-step="-1" aria-label="上移 '+esc(c.label)+'" '+(i===0?'disabled':'')+'>↑ 上移</button>'+
  '<button type="button" data-step="1" aria-label="下移 '+esc(c.label)+'" '+(i===next.length-1?'disabled':'')+'>↓ 下移</button></div></li>').join('');
  sync();
 }
 list.oninput=e=>{
  if(!e.target.matches('[data-layout-name]'))return;
  const row=e.target.closest('li'),c=next[Number(row.dataset.layoutAt)];c.label=e.target.value;
  row.querySelector('[data-step="-1"]').setAttribute('aria-label','上移 '+c.label);
  row.querySelector('[data-step="1"]').setAttribute('aria-label','下移 '+c.label);
  sync();
 };
 list.onclick=e=>{
  const b=e.target.closest('[data-step]');if(!b)return;
  const at=Number(b.closest('li').dataset.layoutAt),step=Number(b.dataset.step);move(at,at+step,step);
 };
 list.ondragstart=e=>{
  const handle=e.target.closest('.drag-handle');if(!handle)return;
  dragging=handle.closest('li').dataset.layoutId;
  e.dataTransfer.setData('text/plain',dragging);e.dataTransfer.effectAllowed='move';
 };
 list.ondragover=e=>{
  const row=e.target.closest('li');if(!row||dragging==null)return;
  e.preventDefault();e.dataTransfer.dropEffect='move';
  list.querySelector('.drag-over')?.classList.remove('drag-over');row.classList.add('drag-over');
 };
 const clear=()=>{dragging=undefined;list.querySelector('.drag-over')?.classList.remove('drag-over');};
 list.ondragend=clear;list.ondragleave=e=>{if(!list.contains(e.relatedTarget))list.querySelector('.drag-over')?.classList.remove('drag-over');};
 list.ondrop=e=>{
  const row=e.target.closest('li');if(!row||dragging==null)return;
  e.preventDefault();const from=next.findIndex(c=>c.id===dragging),to=Number(row.dataset.layoutAt);
  clear();move(from,to);
 };
 $('layout-form').onsubmit=e=>{
  e.preventDefault();if(isDirty())mutate({type:'column-layout',scope,expected,columns:next},()=>{close();msg('欄位設定已儲存。');});
 };
 $('field-form').onsubmit=e=>{
  e.preventDefault();if(!isDirty())mutate({type:'field',scope,label:values(e.target,scope).label},()=>{close();msg('已加入自訂欄位。');});
 };
 draw();
}
$('field-button').onclick=()=>state&&fieldManager('orders');
$('part-field-button').onclick=()=>state&&fieldManager('parts');
$('material-import-button').onclick=async()=>{
 if(!state||busy)return;
 try{const {materialSheet}=await import('./material-ui.mjs');await refresh();materialSheet({state,open,close,fail,msg,mutate,editor:$('editor'),esc});}
 catch(e){msg(e.message,true);}
};

$('orders').onclick=e=>{const id=e.target.dataset.edit;if(id)editForm(state.orders.find(o=>o.id===id));};
$('orders').onchange=e=>{const id=e.target.dataset.arrival;if(!id)return;const o=state.orders.find(o=>o.id===id);mutate({...o,type:'edit',received:e.target.checked},()=>msg('到料狀態已更新。'));};
$('parts').onclick=e=>{const a=e.target.dataset;if(a.partEdit)partForm(state.parts.find(p=>p.id===a.partEdit));if(a.use)begin(state.parts.find(p=>p.id===a.use));};
for(const k of ['search','part-search','filter'])$(k).oninput=()=>state&&render();
sharingGate().then(allowed=>{if(allowed)return refresh();}).catch(e=>msg(e.message,true));
