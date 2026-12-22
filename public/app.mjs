import {lookupOffers,layout,customFields,activeOrders,activeParts,orderBatches,orderReference,orderBatchReference,formatOpenedAt,filterOrderBatches,visibleLayout,hiddenColumns} from './model.mjs';
import {sharingGate} from './sharing.mjs';
let state,draft=null,busy=false;
const batchFold=new Map();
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
const owner=()=>['owner','local'].includes(document.documentElement.dataset.partsRole);
const getRows=scope=>scope==='parts'?activeParts(state):activeOrders(state);
const columnSet=scope=>visibleLayout(state,scope);
function readCell(row,scope,id){
 if(id==='unitCents')return (scope==='orders'?row.unitCents:row.cents)/100;
 if(['machine','name','vendor','internal','qty','mr','po','eta','received','totalCents'].includes(id))return row[id];
 return row.custom?.[id];
}
function textCell(row,scope,id){
 const v=readCell(row,scope,id);
 if(id==='unitCents')return 'NT$ '+fmt(v*100);
 if(id==='totalCents')return 'NT$ '+fmt(v);
 return v??(id==='eta'?'未確認':'—');
}
function rowCells(row,scope,columns){
 return columns.map(c=>'<td data-column-value="'+esc(c.id)+'">'+(c.id==='received'?arrived(c.label,row):
  c.id==='totalCents'?esc(textCell(row,scope,c.id)):
  '<button type="button" class="grid-cell" data-cell="'+esc(c.id)+'" aria-label="編輯 '+esc(c.label)+'">'+
   esc(textCell(row,scope,c.id)||'—')+'</button>')+'</td>').join('');
}
function table(rows,scope,{groups=[],filtering=false}={}){
 const order=scope==='orders',columns=columnSet(scope),title=order?'料件訂單清單':'料號庫清單';
 const header=columns.map(c=>'<th scope="col" data-column-head="'+esc(c.id)+'"><span class="header-name">'+esc(c.label)+'</span>'+
  (owner()?'<button type="button" class="col-handle" data-handle="'+esc(c.id)+'" aria-label="拖曳 '+esc(c.label)+'" title="按住拖曳；鍵盤用左右鍵">⠿</button>'+
  '<button type="button" class="col-edit" data-col-edit="'+esc(c.id)+'" aria-label="設定 '+esc(c.label)+'">⋯</button>':'')+'</th>').join('');
 const row=row=>'<tr '+(order?'data-order-id':'data-part-id')+'="'+esc(row.id)+'"'+(row.received?' class="received"':'')+'>'+
  rowCells(row,scope,columns)+'<td class="row-actions">'+
  (order?'<small class="hint" data-order-reference>'+esc(orderReference(row))+'</small> ':
   '<button type="button" class="primary" data-use="'+esc(row.id)+'">帶入訂單</button> ')+
  (owner()?'<button type="button" class="grid-remove" data-remove-record="'+esc(row.id)+'" aria-label="移除 '+esc(row.name)+'">移除</button>':'')+'</td></tr>';
 const body=order?groups.map((g,i)=>{
  const visible=g.visibleRows;
  const folded=batchFold.get(g.id)??(!filtering&&groups.length>10&&i>=3);
  return '<tbody data-batch-id="'+esc(g.id)+'" data-batch-folded="'+folded+'">'+(folded?'':visible.map(row).join(''))+
   '<tr class="saved-batch"><td colspan="'+(columns.length+1)+'"><span class="saved-batch-content">'+
   '<button type="button" data-batch-toggle="'+esc(g.id)+'" aria-expanded="'+(!folded)+'">'+(folded?'展開':'收合')+'</button> '+
   '<strong data-batch-reference>'+esc(orderBatchReference(g.id))+'</strong> <span data-batch-opened>開單時間（台北）：'+esc(formatOpenedAt(g.openedAt))+'</span> '+
   '<strong>本批合計：NT$ '+fmt(g.totalCents)+'</strong> <span class="hint">共 '+g.rows.length+' 筆'+(visible.length!==g.rows.length?'（包含篩選未顯示列）':'')+'</span>'+
   '<button type="button" data-batch-import="'+esc(g.id)+'">匯入此批 Excel</button> '+
   '<button type="button" data-batch-add="'+esc(g.id)+'" aria-label="第 '+(i+1)+' 批新增一列">＋ 新增一列</button></span></td></tr></tbody>';
 }).join(''):'<tbody>'+rows.map(row).join('')+'</tbody>';
 return '<div class="table-wrap" role="region" aria-label="'+title+'（可水平捲動）" tabindex="0"><table aria-label="'+title+'"><thead><tr>'+
 header+'<th scope="col">操作</th></tr></thead>'+body+
 (!(order?groups.length:rows.length)?'<tbody><tr><td colspan="'+(columns.length+1)+'">沒有符合的資料。</td></tr></tbody>':'')+'</table></div>';
}
function focusHeader(scope,id){
 const handle=[...$(scope).querySelectorAll('[data-handle]')].find(e=>e.dataset.handle===id);
 handle?.focus({preventScroll:true});
}
function reorder(scope,from,to){
 if(busy||from===to)return;
 const expected=layout(state,scope),next=columnSet(scope).map(c=>c.id),a=next.indexOf(from),b=next.indexOf(to);
 if(a<0||b<0)return;
 next.splice(a,1);next.splice(b,0,from);
 const positions=new Set(next),byId=new Map(expected.map(c=>[c.id,c]));let i=0;
 const columns=expected.map(c=>positions.has(c.id)?byId.get(next[i++]):c);
 mutate({type:'column-layout',scope,expected,columns},()=>{focusHeader(scope,from);msg('欄位順序已儲存。');});
}
function bindHeader(scope){
 const wrap=$(scope).querySelector('.table-wrap');
 if(!wrap||!owner())return;
 let grip=null, timer=null;
 const clear=()=>{
  wrap.querySelectorAll('.col-target,.col-moving').forEach(x=>x.classList.remove('col-target','col-moving'));
  if(timer!=null){clearInterval(timer);timer=null;}
  grip=null;
 };
 const target=()=>{
  if(!grip?.moved)return;
  const rect=wrap.getBoundingClientRect(),head=wrap.querySelector('thead').getBoundingClientRect();
  const x=Math.max(rect.left+2,Math.min(rect.right-2,grip.x));
  const hit=document.elementFromPoint(x,head.top+head.height/2)?.closest('[data-column-head]');
  wrap.querySelector('.col-target')?.classList.remove('col-target');
  grip.to=hit&&wrap.contains(hit)?hit.dataset.columnHead:'';
  if(grip.to)hit.classList.add('col-target');
 };
 const scroll=()=>{
  if(!grip?.moved)return;
  const rect=wrap.getBoundingClientRect();
  const v=grip.x<rect.left+24?-12:grip.x>rect.right-24?12:0;
  if(v){wrap.scrollLeft+=v;target();}
 };
 wrap.addEventListener('pointerdown',e=>{
  const h=e.target.closest('[data-handle]');
  if(!h||e.button!==0||busy||grip)return;
  h.setPointerCapture(e.pointerId);
  grip={pointer:e.pointerId,from:h.dataset.handle,start:e.clientX,x:e.clientX,y:e.clientY,to:'',moved:false};
 });
 wrap.addEventListener('pointermove',e=>{
  if(!grip||e.pointerId!==grip.pointer)return;
  grip.x=e.clientX;
  if(!grip.moved&&Math.abs(grip.x-grip.start)>7){
   grip.moved=true;wrap.querySelector('.col-handle:active')?.closest('th')?.classList.add('col-moving');
   timer=setInterval(scroll,32);
  }
  if(grip.moved){e.preventDefault();target();}
 });
 wrap.addEventListener('pointerup',e=>{
  if(!grip||e.pointerId!==grip.pointer)return;
  const rect=wrap.getBoundingClientRect();
  grip.x=e.clientX;target();
  const {from,to,moved}=grip;
  clear();
  if(moved&&to&&e.clientX>=rect.left-25&&e.clientX<=rect.right+25&&e.clientY>=rect.top-16&&e.clientY<=rect.top+90)reorder(scope,from,to);
 });
 for(const name of ['pointercancel','lostpointercapture'])wrap.addEventListener(name,clear);
 wrap.addEventListener('keydown',e=>{
  const h=e.target.closest('[data-handle]');
  if(!h||!['ArrowLeft','ArrowRight'].includes(e.key))return;
  e.preventDefault();const columns=columnSet(scope),i=columns.findIndex(c=>c.id===h.dataset.handle),other=columns[i+(e.key==='ArrowLeft'?-1:1)];
  if(other)reorder(scope,h.dataset.handle,other.id);
 });
}
function startCell(scope,button){
 const td=button.closest('td'),tr=td.closest('tr'),id=tr.dataset.orderId||tr.dataset.partId;
 const row=getRows(scope).find(x=>x.id===id),key=button.dataset.cell,col=columnSet(scope).find(c=>c.id===key);
 if(!row||!col||busy)return;
 const grid=$(scope);
 if(grid.querySelector('.cell-form'))grid.querySelector('[data-cell-cancel]').click();
 const baseRevision=state.revision,cp=customFields(state,scope).some(f=>f.id===key);
 const valueIn=readCell(row,scope,key);
 const opts=key==='eta'?'type="date"':key==='qty'?'type="number" min="1" max="999999" step="1" required':key==='unitCents'?'inputmode="decimal" required':key==='machine'?'list="machine-list" maxlength="120"':'maxlength="'+(cp?500:120)+'"';
 button.hidden=true;
 const f=document.createElement('form');f.className='cell-form';
 f.innerHTML=input(col.label,'value',valueIn??'',opts)+'<button type="submit">儲存</button><button type="button" data-cell-cancel>取消</button>';
 td.append(f);
 const stop=()=>{f.remove();button.hidden=false;button.focus({preventScroll:true});};
 f.querySelector('[data-cell-cancel]').onclick=stop;
 f.onkeydown=e=>{if(e.key==='Escape'){e.preventDefault();stop();}};
 f.onsubmit=e=>{
  e.preventDefault();
  const value=f.elements.value.value;
  if(String(valueIn??'')===value){stop();return;}
  const patch=cp?{custom:{[key]:value}}:{[key==='unitCents'?'price':key]:value};
  mutate(scope==='orders'?{type:'edit-row',id,version:row.version,patch}:{type:'edit-catalog-row',id,baseRevision,patch},
   ()=>msg('儲存了「'+col.label+'」。'));
 };
 f.elements.value.focus();
}
function gridOptions(scope,kind,id){
 if(!owner())return;
 const holder=$(scope+'-controls'),all=layout(state,scope);
 const closePanel=()=>{holder.innerHTML='';holder.hidden=true;};
 holder.hidden=false;
 if(kind==='add'){
  holder.innerHTML='<form class="grid-controls">'+input('新欄位名稱','label','','required maxlength="30"')+
   '<button type="submit" class="primary">加入欄位</button><button type="button" data-grid-close>取消</button></form>';
  holder.querySelector('form').onsubmit=e=>{e.preventDefault();mutate({type:'field',scope,label:e.target.elements.label.value},()=>{closePanel();msg('已加入自訂欄位。');});};
 }else if(kind==='edit'){
  const c=all.find(x=>x.id===id);if(!c){closePanel();return;}
  const custom=customFields(state,scope).some(x=>x.id===id),baseRevision=state.revision;
  holder.innerHTML='<form class="grid-controls">'+input('欄位名稱','label',c.label,'required maxlength="30"')+
   '<button type="submit" class="primary">重新命名</button><button type="button" data-grid-remove>'+ (custom?'移除欄位':'隱藏欄位')+'</button><button type="button" data-grid-close>取消</button></form>';
  holder.querySelector('form').onsubmit=e=>{
   e.preventDefault();const label=e.target.elements.label.value;
   mutate({type:'column-layout',scope,expected:all,columns:all.map(x=>x.id===id?{...x,label}:x)},()=>{closePanel();msg('欄位名稱已儲存。');});
  };
  holder.querySelector('[data-grid-remove]').onclick=()=>{
   if(custom&&!window.confirm('要移除這個自訂欄位嗎？原有資料會保留，可在「還原」找回。'))return;
   mutate(custom?{type:'field-remove',scope,id,baseRevision}:{type:'column-visibility',scope,id,hidden:true,baseRevision},
    ()=>{closePanel();msg(custom?'已移除欄位；可還原。':'已隱藏欄位；資料不受影響。');});
  };
 }else{
  const records=(scope==='orders'?state.removedOrders:state.removedParts)??[];
  const fields=state.removedFields?.[scope]??[],hidden=hiddenColumns(state,scope);
  const restore=(kind,id,title)=>'<button type="button" data-grid-restore="'+kind+'" data-grid-id="'+esc(id)+'">'+esc(title)+'</button>';
  holder.innerHTML='<div class="grid-controls restore-controls" aria-label="還原列與欄位"><span>還原列與欄位</span>'+
   (records.length||fields.length||hidden.length?'':'<span class="hint">沒有可還原的項目。</span>')+
   records.map(r=>restore('row',r.record.id,'還原列：'+r.record.name)).join('')+
   fields.map(r=>restore('field',r.field.id,'還原欄位：'+(r.column?.label??r.field.label))).join('')+
   hidden.map(id=>restore('hidden',id,'顯示欄位：'+(all.find(x=>x.id===id)?.label??id))).join('')+'<button type="button" data-grid-close>關閉</button></div>';
  holder.querySelectorAll('[data-grid-restore]').forEach(b=>b.onclick=()=>{
   const id=b.dataset.gridId,baseRevision=state.revision,kind=b.dataset.gridRestore;
   const action=kind==='row'?{type:'row-restore',scope,id,baseRevision,version:records.find(x=>x.record.id===id)?.record.version}:
   kind==='field'?{type:'field-restore',scope,id,baseRevision}:{type:'column-visibility',scope,id,baseRevision,hidden:false};
   mutate(action,()=>{gridOptions(scope,'restore');msg('已還原。');});
  });
 }
 holder.querySelector('[data-grid-close]').onclick=closePanel;
 holder.querySelector('input')?.focus();
}
const msg=(text,error=false)=>{const x=$('message');x.textContent=text;x.hidden=!text;x.className=error?'error':'notice';};
function fail(text){const x=$('form-error');x.textContent=text;x.hidden=false;}
function open(title,body){$('dialog-title').textContent=title;$('dialog-body').innerHTML=body;$('form-error').hidden=true;if(!$('editor').open)$('editor').showModal();}
function close(){if(!busy)$('editor').close();}
$('close-dialog').onclick=close;
$('editor').addEventListener('cancel',e=>{if(busy)e.preventDefault();});
function tab(id){for(const b of document.querySelectorAll('[data-tab]'))b.setAttribute('aria-pressed',String(b.dataset.tab===id));
 for(const k of ['orders','parts'])$(k+'-pane').hidden=k!==id;
}
document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>tab(b.dataset.tab));
function matching(x,q){return !q||x.join(' ').toUpperCase().includes(q.trim().toUpperCase());}
function renderTable(rows,scope,view){
 const holder=$(scope),before=holder.querySelector('.table-wrap')?.scrollLeft??0;
 holder.innerHTML=table(rows,scope,view);
 holder.querySelector('.table-wrap').scrollLeft=before;bindHeader(scope);
}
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
 const from=$('order-from').value,to=$('order-to').value,query=$('search').value,arrival=$('filter').value;
 $('order-filter-error').hidden=!(from&&to&&from>to);
 renderTable([],'orders',{groups:filterOrderBatches(state,{from,to,query,arrival}),filtering:!!(from||to||query.trim()||arrival!=='all')});
 const ps=state.parts.filter(p=>matching([p.name,p.machine,p.vendor,p.internal,...Object.values(p.custom??{})],$('part-search').value));
 renderTable(ps,'parts');
}
async function refresh(){const r=await fetch('/api/state');if(!r.ok)throw Error('無法讀取訂單。');state=await r.json();render();}
async function mutate(a,then,presentError){
 if(busy)return; busy=true;
 const locked=[...document.querySelectorAll('input[data-arrival]:not(:disabled), #editor button:not(:disabled), .cell-form button:not(:disabled), .grid-controls button:not(:disabled), #orders-draft button:not(:disabled), #parts-draft button:not(:disabled)')];
 locked.forEach(el=>el.disabled=true);
 try{
  const r=await fetch('/api/state',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(a)});
  const out=await r.json();if(!r.ok)throw Error(out.error||'儲存失敗。');
  state=out;render();busy=false;then?.();
 }catch(e){if(presentError)presentError(e.message);else if($('editor').open)fail(e.message);else {msg(e.message,true);await refresh().catch(()=>{});}}
 finally{busy=false;locked.forEach(el=>el.disabled=false);}
}
function values(form,scope='orders'){
 const o=Object.fromEntries(new FormData(form));
 o.custom=Object.fromEntries(customFields(state,scope).map(f=>[f.id,o['custom-'+f.id]||'']));return o;
}
function addPartRow(){
 const host=$('parts-draft');
 if(!host.hidden){host.querySelector('input')?.focus();return;}
 host.hidden=false;
 const cells=fields({
  machine:l=>input(l+'（可自行輸入）','machine','','list="machine-list" required maxlength="120"'),
  name:l=>input(l,'name','','required maxlength="120"'),
  vendor:l=>input(l,'vendor','','maxlength="120"'),
  internal:l=>input(l,'internal','','maxlength="120"'),
  unitCents:l=>input(l+'（NT$）','price','','inputmode="decimal" required')
 },{},'parts');
 host.innerHTML='<form id="part-form" aria-label="新增料件列"><div class="table-wrap"><div class="catalog-entry">'+cells+
  '</div></div><div class="form-actions"><span class="hint">兩種料號至少填一種。改料號庫的價格不會改到舊訂單。</span><button type="button" data-draft-cancel>取消新增</button><button type="submit" class="primary">儲存料件</button></div></form>';
 const close=()=>{host.hidden=true;host.replaceChildren();};
 host.querySelector('[data-draft-cancel]').onclick=close;
 host.querySelector('form').onsubmit=e=>{e.preventDefault();mutate({type:'part',...values(e.target,'parts')},()=>{close();msg('料件已儲存。');});};
 host.querySelector('input')?.focus();
}
const blank=(p)=>({key:p?.vendor||p?.internal||'',offerId:p?.id||'',machine:p?.machine||'',qty:'1',custom:{},eta:'',mr:'',po:''});
let draftBatch;
function begin(p,batchId){
 tab('orders');
 if(draft){$('orders-draft').scrollIntoView({block:'nearest'});return;}
 draft=[blank(p)];draftBatch=batchId;orderForm();$('orders-draft').querySelector('input')?.focus();
}
function endDraft(){
 draft=null;draftBatch=undefined;const host=$('orders-draft');host.hidden=true;host.replaceChildren();
}
function selectedOffer(r,offers=lookupOffers(state,r.key)){
 return offers.length===1?offers[0]:offers.find(o=>o.id===r.offerId);
}
function sum(r,p=selectedOffer(r)){const n=Number(r.qty),c=p?.cents*n;return p&&/^\d{1,6}$/.test(r.qty)&&n>0&&Number.isSafeInteger(c)&&c<=1e14?c:0;}
function linePreview(i){
 const r=draft[i], offers=lookupOffers(state,r.key),p=selectedOffer(r,offers),fs=$('orders-draft').querySelector('[data-row="'+i+'"]');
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
 const add=draft.reduce((n,v)=>n+sum(v),0), prior=orderBatches(state).find(b=>b.id===draftBatch)?.totalCents??0;
 $('batch-total').textContent=(draftBatch?'追加後本批合計：NT$ ':'本批合計：NT$ ')+fmt(add+prior);
}
function orderForm(activeIndex){
 const host=$('orders-draft');host.hidden=false;
 const before=host.querySelector('.table-wrap')?.scrollLeft??0;
 host.innerHTML='<form id="order-form" aria-label="新增訂單列"><p class="hint">'+(draftBatch?'追加到這一批。':'正在建立新的一批。')+'先輸入料號帶出品名、單價及預設機台。</p>'+
 '<div class="table-wrap" role="region" aria-label="新增訂單表格（可水平捲動）" tabindex="0"><table><thead><tr>'+
 ['料號先選',label('name')+'／'+label('unitCents'),label('machine'),label('qty'),'本列小計','其他資料','操作'].map(x=>'<th scope="col">'+esc(x)+'</th>').join('')+
 '</tr></thead><tbody>'+draft.map((r,i)=>'<tr data-row="'+i+'"><td>'+input('料號','key',r.key,'list="part-list" required maxlength="120"')+
 '<label class="offer-picker" hidden>選擇供應料件<select name="offerId" aria-label="選擇供應料件"></select></label></td><td><p class="match"></p><div class="matched-codes"></div></td><td>'+
 input(label('machine')+'（可改）','machine',r.machine,'list="machine-list" maxlength="120"')+'</td><td>'+
 input(label('qty'),'qty',r.qty,'type="number" min="1" max="999999" step="1" required')+'</td><td><span class="subtotal"></span></td><td><details '+
 (r.eta||r.mr||r.po||Object.values(r.custom).some(Boolean)?'open':'')+'><summary>更多欄位</summary><div class="form-grid">'+details(r)+'</div></details></td>'+
 '<td>'+(draft.length>1?'<button type="button" data-remove="'+i+'">移除這列</button>':'—')+'</td></tr>').join('')+
 '</tbody></table></div><p id="draft-error" role="alert" hidden></p><div class="form-actions"><button type="button" id="add-row">＋ 新增一列</button>'+
 '<output id="batch-total"></output><button type="button" id="cancel-draft">取消新增</button><button type="submit" class="primary">儲存訂單</button></div></form>';
 host.querySelector('.table-wrap').scrollLeft=before;
 const failDraft=message=>{const n=$('draft-error');n.textContent=message;n.hidden=false;};
 draft.forEach((_,i)=>linePreview(i));
 const form=$('order-form');
 form.oninput=e=>{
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
 form.onchange=e=>{if(e.target.name==='offerId')form.oninput(e);};
 $('add-row').onclick=()=>{if(draft.length>=30){failDraft('一次最多新增 30 列。');return;}draft.push(blank());orderForm(draft.length-1);};
 $('cancel-draft').onclick=endDraft;
 form.querySelectorAll('[data-remove]').forEach(b=>b.onclick=()=>{draft.splice(Number(b.dataset.remove),1);orderForm();});
 if(activeIndex!=null)form.querySelector('[data-row="'+activeIndex+'"] input')?.focus();
 form.onsubmit=e=>{
  e.preventDefault();const rows=[];
  for(const [i,r] of draft.entries()){
   const offers=lookupOffers(state,r.key),p=selectedOffer(r,offers);
   if(!p)return failDraft('第 '+(i+1)+' 列：'+(offers.length?'請選擇供應料件再儲存。':'料號還未對應，請確認或先新增料件。'));
   rows.push({...r,partId:p.id,offerRevision:{cents:p.cents,machine:p.machine,vendor:p.vendor,internal:p.internal,name:p.name}});
  }
  mutate({type:'create',rows,...(draftBatch?{batchId:draftBatch}:{})},()=>{endDraft();tab('orders');msg('已新增 '+rows.length+' 筆訂單。');},failDraft);
 };
}
$('new-top').onclick=()=>state&&begin();
$('part-button').onclick=()=>state&&addPartRow();
$('field-button').onclick=()=>state&&gridOptions('orders','add');
$('part-field-button').onclick=()=>state&&gridOptions('parts','add');
$('orders-restore').onclick=()=>state&&gridOptions('orders','restore');
$('parts-restore').onclick=()=>state&&gridOptions('parts','restore');
const openMaterial=async(batchId='')=>{
 if(!state||busy)return;
 try{const {materialSheet}=await import('./material-ui.mjs');await refresh();if(batchId&&!orderBatches(state).some(g=>g.id===batchId))return msg('找不到要匯入的訂單批次。',true);materialSheet({state,open,close,fail,msg,mutate,editor:$('editor'),esc,batchId});}
 catch(e){msg(e.message,true);}
};

$('material-import-button').onclick=()=>openMaterial();

for(const scope of ['orders','parts']){
 $(scope).onclick=e=>{
  const b=e.target.closest('button');if(!b||busy)return;
  if(b.dataset.cell){startCell(scope,b);return;}
  if(b.dataset.colEdit){gridOptions(scope,'edit',b.dataset.colEdit);return;}
  if(b.dataset.batchToggle){
   const id=b.dataset.batchToggle;
   batchFold.set(id,b.getAttribute('aria-expanded')==='true');render();
   [...$('orders').querySelectorAll('[data-batch-toggle]')].find(x=>x.dataset.batchToggle===id)?.focus({preventScroll:true});
   return;
  }
  if(b.dataset.batchImport){openMaterial(b.dataset.batchImport);return;}
  if(b.dataset.batchAdd){begin(undefined,b.dataset.batchAdd);return;}
  if(b.dataset.use){begin(activeParts(state).find(x=>x.id===b.dataset.use));return;}
  if(b.dataset.removeRecord&&owner()){
   const row=getRows(scope).find(x=>x.id===b.dataset.removeRecord);
   if(!row||!window.confirm('移除這一列？可在「還原」找回，不會永久刪除。'))return;
   mutate({type:'row-remove',scope,id:row.id,version:row.version,baseRevision:state.revision},()=>msg('已移除一列，可還原。'));
  }
 };
}
$('orders').onchange=e=>{
 const id=e.target.dataset.arrival;if(!id||busy)return;
 const row=activeOrders(state).find(o=>o.id===id);if(!row)return;
 mutate({type:'edit-row',id,version:row.version,patch:{received:e.target.checked}},()=>msg('到料狀態已更新。'));
};
for(const k of ['search','order-from','order-to','filter'])$(k).oninput=()=>{batchFold.clear();if(state)render();};
$('part-search').oninput=()=>state&&render();
sharingGate().then(allowed=>{if(allowed)return refresh();}).catch(e=>msg(e.message,true));
