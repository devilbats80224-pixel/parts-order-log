import {lookupOffers,layout,customFields,activeOrders,activeParts,orderBatches,numberedOrderBatches,removedOrderBatches,removedOrderRows,orderReference,orderNumberLabel,orderPeriods,formatOpenedAt,filterOrderBatches,catalogClasses,catalogPath,catalogUnitCents,money,catalogInClass,catalogModelLabels,catalogMachineLabels,catalogMachineInput,catalogMachineEditPlan,catalogMachineCandidates,newModelMachineCandidates,splitNewModelMachineNames,splitMachineNames,purchaseDefaultMachine,catalogPathsForPart,catalogBranchIds,catalogOffers,visibleLayout,hiddenColumns} from './model.mjs';
import {sharingGate} from './sharing.mjs';
import {mountReleaseClient} from './release-client.mjs';
import {decodeSafePartPhoto} from './part-photo-input.mjs';
const webRelease=mountReleaseClient();
let state,draft=null,busy=false;
const batchFold=new Map(), periodFold=new Map(), orderScroll=new Map();
const searchBatchFold=new Map(),searchPeriodFold=new Map();let filterSignature='';
let catalogSelection='', selectedOrderStatus='all';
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
const orderRemoveAllowed=()=>owner()||document.documentElement.dataset.partsRole==='member'&&document.documentElement.dataset.partsCanDeleteOrders==='true';
const sharedRole=()=>document.documentElement.dataset.partsRole;
const photoOwner=()=>sharedRole()==='owner';
let photoIds=new Set(),photoEnabled=false,photoEpoch=0,photoVersion=0,photoBusy=false;
const photoPath=id=>'/api/part-photo/'+encodeURIComponent(id);
const photoURL=id=>photoPath(id)+'?v='+photoVersion;
function photoCell(row,scope){
 const id=scope==='orders'?row.partId:row.id, known=photoIds.has(id);
 if(!photoEnabled||!id)return '';
 return (known?'<button type="button" class="part-photo-thumb" data-photo-view="'+esc(id)+'" aria-label="放大 '+esc(row.name||row.vendor||row.internal||'料件')+' 的圖片"><img alt="" src="'+esc(photoURL(id))+'" loading="lazy" decoding="async" width="48" height="48"></button> ':'')+
 (scope==='parts'&&photoOwner()?'<button type="button" class="part-photo-edit" data-photo-edit="'+esc(id)+'">'+(known?'更換圖片':'加圖片')+'</button> ':'');
}
function photoControls(row,scope){
 const id=scope==='orders'?row.partId:row.id;
 return photoEnabled&&id?'<span data-photo-controls="'+esc(id)+'">'+photoCell(row,scope)+'</span>':'';
}
function bindPhotoErrors(holder){
 for(const image of holder.querySelectorAll('.part-photo-thumb img'))image.addEventListener('error',()=>{image.closest('button').hidden=true;},{once:true});
}
function refreshPartPhotoControls(id){
 for(const scope of ['orders','parts'])for(const el of $(scope).querySelectorAll('[data-photo-controls]')){
  if(el.dataset.photoControls!==id)continue;
  const tr=el.closest('tr'),row=getRows(scope).find(r=>r.id===(scope==='orders'?tr.dataset.orderId:tr.dataset.partId));
  if(!row)continue;
  el.innerHTML=photoCell(row,scope);bindPhotoErrors(el);
 }
}
async function loadPhotoIds(){
 if(!['owner','member'].includes(sharedRole()))return;
 const epoch=++photoEpoch;
 try{
  const response=await fetch('/api/part-photo',{cache:'no-store'});
  if(!response.ok)throw Error('無法讀取料件圖片。');
  const result=await response.json();
  if(!Array.isArray(result.partIds)||result.partIds.some(id=>typeof id!=='string'))throw Error('無法讀取料件圖片。');
  if(epoch!==photoEpoch)return;
  photoIds=new Set(result.partIds);photoEnabled=true;
 }catch(e){if(epoch!==photoEpoch)return;photoEnabled=false;photoIds.clear();msg(e.message,true);}
}
const photoDialog=()=>$('part-photo-dialog');
function closePhoto(){if(!photoBusy)photoDialog().close();}
function showPhoto(id,edit){
 if(!photoEnabled||(!photoIds.has(id)&&!edit)||edit&&!photoOwner())return;
 const part=state.parts.find(p=>p.id===id);
 if(edit&&!part)return;
 $('part-photo-title').textContent=part?.name||part?.vendor||part?.internal||'料件圖片';
 $('part-photo-image').hidden=!photoIds.has(id);
 $('part-photo-image').removeAttribute('src');
 if(photoIds.has(id))$('part-photo-image').src=photoURL(id);
 $('part-photo-manage').hidden=!edit;
 $('part-photo-remove').hidden=!photoIds.has(id);
 $('part-photo-file').value='';
 $('part-photo-error').hidden=true;
 photoDialog().dataset.partId=id;
 photoDialog().showModal();
}
function photoError(value){$('part-photo-error').textContent=value;$('part-photo-error').hidden=false;}
async function photoJPEG(file){
 const bitmap=await decodeSafePartPhoto(file);
 try{
  let side=1024;
  while(side>=256){
   const ratio=Math.min(1,side/Math.max(bitmap.width,bitmap.height)),canvas=document.createElement('canvas');
   canvas.width=Math.max(1,Math.round(bitmap.width*ratio));canvas.height=Math.max(1,Math.round(bitmap.height*ratio));
   const ctx=canvas.getContext('2d',{alpha:false});
   if(!ctx)throw Error('裝置無法縮小圖片。');
   ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
   for(const quality of [.84,.68,.5,.36]){
    const jpeg=canvas.toDataURL('image/jpeg',quality);
    const data=jpeg.startsWith('data:image/jpeg;base64,')?jpeg.slice(23):'';
    if(data&&data.length<=262144)return data;
   }
   canvas.width=canvas.height=1;side=Math.floor(side*.7);
  }
  throw Error('圖片壓縮後仍太大，請換一張。');
 }finally{bitmap.close();}
}
async function changePhoto(remove){
 const id=photoDialog().dataset.partId;
 if(photoBusy||!photoOwner()||!photoEnabled||!id||remove&&!photoIds.has(id))return;
 if(remove&&!window.confirm('確定移除這個料號的圖片？所有連結訂單將不再顯示。'))return;
 photoBusy=true;$('part-photo-error').hidden=true;
 const controls=[...$('part-photo-manage').querySelectorAll('button,input')];controls.forEach(x=>x.disabled=true);
 try{
  if(!await webRelease.check({force:true}))return;
  const opts=remove?{method:'DELETE'}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({data:await photoJPEG($('part-photo-file').files[0])})};
  const response=await fetch(photoPath(id),opts);
  if(!response.ok){const failure=await response.json().catch(()=>null);throw Error(failure?.error||'圖片儲存失敗。');}
  ++photoEpoch;++photoVersion;
  if(remove)photoIds.delete(id);else photoIds.add(id);
  photoBusy=false;closePhoto();refreshPartPhotoControls(id);msg(remove?'已移除圖片。':'已儲存圖片。');
 }catch(e){photoError(e.message);}
 finally{photoBusy=false;controls.forEach(x=>x.disabled=false);}
}
$('part-photo-close').onclick=closePhoto;
$('part-photo-image').onerror=()=>{$('part-photo-image').hidden=true;photoError('圖片暫時無法顯示，請稍後再試。');};
$('part-photo-manage').onsubmit=e=>{e.preventDefault();changePhoto(false);};
$('part-photo-remove').onclick=()=>changePhoto(true);
photoDialog().onclick=e=>{
 if(e.target!==photoDialog())return;
 const b=photoDialog().getBoundingClientRect();
 if(e.clientX<b.left||e.clientX>=b.right||e.clientY<b.top||e.clientY>=b.bottom)closePhoto();
};
photoDialog().addEventListener('cancel',e=>{if(photoBusy)e.preventDefault();});
photoDialog().addEventListener('close',()=>{$('part-photo-image').removeAttribute('src');$('part-photo-file').value='';delete photoDialog().dataset.partId;});

const getRows=scope=>scope==='parts'?activeParts(state):activeOrders(state);
const columnSet=scope=>visibleLayout(state,scope);
function readCell(row,scope,id){
 if(id==='unitCents'){const cents=scope==='orders'?row.unitCents:catalogUnitCents(row);return cents===null?null:cents/100;}
 if(['machineModel','machine','name','vendor','internal','qty','mr','po','eta','received','totalCents'].includes(id))return row[id];
 return row.custom?.[id];
}
function textCell(row,scope,id){
 const v=readCell(row,scope,id);
 if(scope==='parts'&&id==='machineModel')return catalogModelLabels(state,row).join('／')||v||'—';
 if(scope==='parts'&&id==='machine')return catalogMachineLabels(state,row).join('、')||'—';
 if(id==='unitCents')return v===null?'—':'NT$ '+fmt(v*100);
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
 const row=row=>{
  const paths=order?[]:catalogPathsForPart(state,row);
  return '<tr '+(order?'data-order-id':'data-part-id')+'="'+esc(row.id)+'"'+(row.received?' class="received"':'')+'>'+
  rowCells(row,scope,columns)+'<td class="row-actions">'+photoControls(row,scope)+
  (order?'<small class="hint" data-order-reference>'+esc(orderReference(row))+'</small> ':
   '<button type="button" class="primary" data-use="'+esc(row.id)+'">帶入訂單</button> '+
   '<button type="button" data-part-links="'+esc(row.id)+'">適用機台／模組</button>'+
   (paths.length?'<small class="catalog-linked-paths">'+esc(paths.map(path=>path.map(n=>n.label).join(' › ')).join('；'))+'</small>':' ')+(row.compatibilityNote?'<small class="catalog-linked-paths">共用備註：'+esc(row.compatibilityNote)+'</small>':''))+
  ((scope==='orders'?orderRemoveAllowed():owner())?'<button type="button" class="grid-remove" data-remove-record="'+esc(row.id)+'" aria-label="移除 '+esc(row.name)+'">移除</button>':'')+'</td></tr>';};
 const grid=(rows,name)=>'<div class="table-wrap" role="region" aria-label="'+esc(name)+'（可水平捲動）" tabindex="0"><table aria-label="'+esc(name)+'"><thead><tr>'+
  header+'<th scope="col">操作</th></tr></thead><tbody>'+rows.map(row).join('')+
  (!rows.length?'<tr><td colspan="'+(columns.length+1)+'">沒有符合的資料。</td></tr>':'')+'</tbody></table></div>';
 if(!order)return grid(rows,title);
 if(!groups.length)return '<p class="empty">沒有符合的資料。</p>';
 const period=(p,level,defaultOpen,content)=>{
  const expanded=filtering?!searchPeriodFold.get(p.id):!(periodFold.get(p.id)??!defaultOpen);
  return '<div class="order-period '+level+'"><button type="button" class="period-title" data-period-toggle="'+esc(p.id)+'" aria-expanded="'+expanded+'">'+
   '<span aria-hidden="true">'+(expanded?'▾':'▸')+'</span> '+esc(p.label)+' <small>'+p.count+' 單</small></button>'+(expanded?content():'')+'</div>';
 };
 const drawOrder=(g,i)=>{
  const folded=filtering?!!searchBatchFold.get(g.id):batchFold.get(g.id)??(groups.length>10&&i>=3);
  const orderName=orderNumberLabel(g.number), opened=formatOpenedAt(g.openedAt);
  return '<section class="order-entry" aria-label="'+esc(orderName)+'" data-batch-id="'+esc(g.id)+'" data-batch-folded="'+folded+'">'+
   '<div class="order-line"><button type="button" data-batch-toggle="'+esc(g.id)+'" aria-label="'+(folded?'展開':'收合')+'" aria-expanded="'+(!folded)+'">'+
   '<span aria-hidden="true">'+(folded?'▸':'▾')+'</span> <strong data-batch-reference>'+esc(orderName)+'</strong></button>'+
   (g.openedAt?'<time data-batch-opened data-opened-local="'+esc(opened)+'" datetime="'+esc(g.openedAt)+'" title="'+esc(opened)+'（台北）" aria-label="開單時間（台北）：'+esc(opened)+'">'+esc(opened)+'</time>':
    '<span data-batch-opened>時間未記錄</span>')+'<span class="order-line-count">'+g.rows.length+' 筆</span>'+
   (orderRemoveAllowed()?'<button type="button" class="grid-remove" data-batch-remove="'+esc(g.id)+'" aria-label="'+esc(orderName)+'刪除整張訂單">刪除整單</button>':'')+'</div>'+
   ((g.note||owner())?'<div class="order-note-line">'+
    (g.note?'<p class="order-note" data-order-note title="'+esc(g.note)+'"><strong>備註：</strong>'+esc(g.note)+'</p>':'')+
    (owner()?'<button type="button" data-batch-note="'+esc(g.id)+'" aria-label="'+esc(orderName)+'編輯備註">'+(g.note?'編輯備註':'新增備註')+'</button>':'')+'</div>':'')+

   (folded?'':grid(g.visibleRows,orderName+'料件表')+
    '<div class="order-actions"><strong>本單合計：NT$ '+fmt(g.totalCents)+'</strong>'+
    (g.visibleRows.length!==g.rows.length?'<span class="hint">包含篩選未顯示列</span>':'')+
    '<button type="button" data-batch-import="'+esc(g.id)+'">匯入這張單的 Excel</button>'+
    '<button type="button" data-batch-export="'+esc(g.id)+'">匯出整張單 Excel</button>'+
    '<button type="button" data-batch-add="'+esc(g.id)+'" aria-label="'+esc(orderName)+'新增一列">＋ 新增一列</button></div>')+'</section>';
 };
 const positions=new Map(groups.map((g,i)=>[g.id,i]));
 return orderPeriods(groups).map((y,yi)=>period(y,'by-year',yi===0,()=>
  [...y.months.values()].map((m,mi)=>period(m,'by-month',mi===0,()=>
   [...m.days.values()].map((d,di)=>period({...d,count:d.groups.length},'by-day',di===0,()=>
    d.groups.map(g=>drawOrder(g,positions.get(g.id))).join(''))).join(''))).join(''))).join('');
}

function editBatchNote(button,id){
 if(!owner()||busy)return;
 const group=orderBatches(state).find(g=>g.id===id);
 const section=button.closest('[data-batch-id]');
 if(!group||!section)return;
 const existing=section.querySelector('.batch-note-editor');
 if(existing){existing.querySelector('textarea').focus();return;}
 const form=document.createElement('form');form.className='grid-controls batch-note-editor';
 form.innerHTML='<label>訂單備註<textarea name="note" maxlength="300" rows="2"></textarea></label><button type="submit" class="primary">儲存備註</button><button type="button" data-note-cancel>取消</button>';
 const note=form.elements.note;note.value=group.note;
 const baseRevision=state.revision;
 form.querySelector('[data-note-cancel]').onclick=()=>{form.remove();button.focus();};
 form.onsubmit=e=>{
   e.preventDefault();if(busy||!owner())return;
   if(note.value.trim()===group.note){form.remove();button.focus();return;}
   mutate({type:'batch-note',batchId:id,baseRevision,note:note.value},()=>msg('訂單備註已儲存。'),error=>msg(error,true));
 };
 button.closest('.order-note-line').after(form);note.focus();
}

function focusHeader(scope,id,orderId){
 const parent=orderId?[...$(scope).querySelectorAll('[data-batch-id]')].find(el=>el.dataset.batchId===orderId):$(scope);
 const handle=[...(parent??$(scope)).querySelectorAll('[data-handle]')].find(e=>e.dataset.handle===id);
 handle?.focus({preventScroll:true});
}
function reorder(scope,from,to,orderId){
 if(busy||from===to)return;
 const expected=layout(state,scope),next=columnSet(scope).map(c=>c.id),a=next.indexOf(from),b=next.indexOf(to);
 if(a<0||b<0)return;
 next.splice(a,1);next.splice(b,0,from);
 const positions=new Set(next),byId=new Map(expected.map(c=>[c.id,c]));let i=0;
 const columns=expected.map(c=>positions.has(c.id)?byId.get(next[i++]):c);
 mutate({type:'column-layout',scope,expected,columns},()=>{focusHeader(scope,from,orderId);msg('欄位順序已儲存。');});
}
function bindHeader(scope){
 if(!owner())return;
 for(const wrap of $(scope).querySelectorAll('.table-wrap'))bindGridHeader(scope,wrap);
}
function bindGridHeader(scope,wrap){
 const orderId=wrap.closest('[data-batch-id]')?.dataset.batchId;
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
  if(moved&&to&&e.clientX>=rect.left-25&&e.clientX<=rect.right+25&&e.clientY>=rect.top-16&&e.clientY<=rect.top+90)reorder(scope,from,to,orderId);
 });
 for(const name of ['pointercancel','lostpointercapture'])wrap.addEventListener(name,clear);
 wrap.addEventListener('keydown',e=>{
  const h=e.target.closest('[data-handle]');
  if(!h||!['ArrowLeft','ArrowRight'].includes(e.key))return;
  e.preventDefault();const columns=columnSet(scope),i=columns.findIndex(c=>c.id===h.dataset.handle),other=columns[i+(e.key==='ArrowLeft'?-1:1)];
  if(other)reorder(scope,h.dataset.handle,other.id,orderId);
 });
}
function startCell(scope,button,verified=false){
 if(!verified&&!webRelease.current()){
  void webRelease.check().then(ok=>{if(ok&&button.isConnected)startCell(scope,button,true);});return;
 }
 const td=button.closest('td'),tr=td.closest('tr'),id=tr.dataset.orderId||tr.dataset.partId;
 const row=getRows(scope).find(x=>x.id===id),key=button.dataset.cell,col=columnSet(scope).find(c=>c.id===key);
 if(!row||!col||busy)return;
 const grid=$(scope);
 if(grid.querySelector('.cell-form'))grid.querySelector('[data-cell-cancel]').click();
 const baseRevision=state.revision,cp=customFields(state,scope).some(f=>f.id===key);
 if(scope==='parts'&&key==='machine'){startMachineCell(td,button,row,col,baseRevision);return;}
 const valueIn=readCell(row,scope,key);
 const opts=key==='eta'?'type="date"':key==='qty'?'type="number" min="1" max="999999" step="1" required':key==='unitCents'?'inputmode="decimal" required':key==='machine'?'list="machine-list" maxlength="120"':key==='machineModel'?'list="machine-model-list" maxlength="120"':'maxlength="'+(cp?500:120)+'"';
 button.hidden=true;
 const f=document.createElement('form');f.className='cell-form';
 const derivedModels=scope==='parts'&&key==='machineModel'?catalogModelLabels(state,row):[];
 const note=derivedModels.length?'<div class="hint model-cell-context">分類顯示：'+esc(derivedModels.join('／'))+
  '。這裡輸入的是本筆的手填機型；如要改實際歸類，請調整已連結的機台／模組。<button type="button" data-edit-model-paths>編輯分類關聯</button></div>':'';
 f.innerHTML=note+input(derivedModels.length?'手填 '+col.label:col.label,'value',valueIn??'',opts)+'<button type="submit">儲存</button><button type="button" data-cell-cancel>取消</button>';
 if(derivedModels.length)f.classList.add('model-cell-form');
 td.append(f);
 const stop=()=>{f.remove();button.hidden=false;button.focus({preventScroll:true});};
 f.querySelector('[data-cell-cancel]').onclick=stop;
 const modelPaths=f.querySelector('[data-edit-model-paths]');
 if(modelPaths)modelPaths.onclick=()=>{stop();editPartLinks(row.id);};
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
function startMachineCell(td,button,row,col,baseRevision){
 const initial=catalogMachineInput(state,row), previousDefault=purchaseDefaultMachine(row);
 const keyOf=name=>name.normalize('NFKC').toUpperCase().replace(/\s+/g,'');
 const overrides=new Map(),newModels=new Map();
 let defaultTouched=false, defaultKey=keyOf(previousDefault), plan=null;
 button.hidden=true;
 const form=document.createElement('form');form.className='cell-form machine-cell-form';
 form.innerHTML='<label>'+esc(col.label)+'清單<textarea name="machineList" rows="2" maxlength="17000">'+esc(initial)+'</textarea></label>'+
  '<p class="hint">可用空格、頓號、逗號或換行分隔；含空格的名稱可用雙引號包住。只改這筆料件。</p>'+
  '<div data-machine-paths></div><label>下單預設機台<select name="machineDefault" aria-label="下單預設機台"></select></label>'+
  '<label class="check" data-clear-machines hidden><input type="checkbox" name="clearMachines">確認清空本筆機台、關聯與預設值</label>'+
  '<p data-machine-error role="alert" hidden></p><div class="form-actions">'+
  '<button type="submit">儲存</button><button type="button" data-cell-cancel>取消</button></div>';
 td.append(form);
 const field=form.elements.machineList,select=form.elements.machineDefault,flows=form.querySelector('[data-machine-paths]'),
  clearBox=form.querySelector('[data-clear-machines]'),clear=form.elements.clearMachines, alert=form.querySelector('[data-machine-error]');
 const problem=message=>{alert.hidden=!message;alert.textContent=message??'';};
 const stop=()=>{form.remove();button.hidden=false;button.focus({preventScroll:true});};
 form.querySelector('[data-cell-cancel]').onclick=stop;
 form.onkeydown=e=>{if(e.key==='Escape'){e.preventDefault();stop();}};
 const selectedFor=g=>overrides.has(g.key)?overrides.get(g.key):g.planned;
 const renderPlan=()=>{
  problem('');
  try{plan=catalogMachineEditPlan(state,row,field.value);}
  catch(err){plan=null;problem(err.message);return;}
  const {groups,models,scoped}=plan;
  clearBox.hidden=!!groups.length||!initial;
  if(clearBox.hidden)clear.checked=false;
  const keys=new Set(groups.map(g=>g.key));
  for(const key of overrides.keys())if(!keys.has(key))overrides.delete(key);
  for(const key of newModels.keys())if(!keys.has(key))newModels.delete(key);
  if(!defaultTouched||!keys.has(defaultKey)){
   const old=keyOf(previousDefault);
   if(!defaultTouched&&keys.has(old))defaultKey=old;
   else if(!defaultTouched&&groups.length===1)defaultKey=groups[0].key;
   else if(!keys.has(defaultKey))defaultKey='';
  }
  select.innerHTML=catalogOption('','不設定；下單時填寫',!defaultKey)+groups
   .map(g=>catalogOption(g.key,g.label,g.key===defaultKey)).join('');
  flows.innerHTML=groups.map((g,i)=>{
   const chosen=selectedFor(g);
   if(g.available.length===1&&chosen?.length===1){
    const only=g.available[0];
    return '<p class="hint">'+esc(only.path)+(only.priorIds.length?'（保留原有關聯）':'')+'</p>';
   }
   if(g.available.length){
    const rows=g.available.map(opt=>'<label class="check"><input type="checkbox" data-machine-select="'+i+'" value="'+esc(opt.id)+'" '+
     (chosen?.includes(opt.id)?'checked':'')+'>'+esc(opt.path)+(opt.priorIds.length?'（保留原有機台／模組關聯）':'')+'</label>').join('');
    return '<fieldset><legend>'+esc(g.label)+(chosen===null?'：請選機型':'：機台關聯')+'</legend>'+rows+
     '<label class="check"><input type="checkbox" data-machine-free="'+i+'" '+(Array.isArray(chosen)&&!chosen.length?'checked':'')+'>只記在本筆，不歸類</label></fieldset>';
   }
   if(!owner()||!models.length)return '<p class="hint">'+esc(g.label)+'：只記在本筆，不歸類</p>';
   const selected=newModels.get(g.key)??'';
   return '<label>'+esc(g.label)+'：放入機型（選填）<select data-create-machine="'+i+'" aria-label="'+esc(g.label+' 放入機型')+'">'+
     catalogOption('','只記在本筆，不歸類',!selected)+models.map(n=>catalogOption(n.id,n.label+(n.id===scoped?'（本筆機型）':''),n.id===selected)).join('')+
     '</select></label>';
  }).join('');
 };
 field.oninput=renderPlan;
 select.onchange=()=>{defaultTouched=true;defaultKey=select.value;};
 flows.onchange=e=>{
  const el=e.target, n=el.dataset.machineSelect ?? el.dataset.machineFree ?? el.dataset.createMachine;
  if(n===undefined||!plan?.groups[Number(n)])return;
  const g=plan.groups[Number(n)];
  if(Object.hasOwn(el.dataset,'createMachine')){if(el.value)newModels.set(g.key,el.value);else newModels.delete(g.key);return;}
  if(Object.hasOwn(el.dataset,'machineFree')){
   overrides.set(g.key,el.checked?[]:null);
   if(el.checked)for(const box of flows.querySelectorAll('[data-machine-select="'+n+'"]'))box.checked=false;
  }else{
   const ids=[...flows.querySelectorAll('[data-machine-select="'+n+'"]:checked')].map(box=>box.value);
   overrides.set(g.key,ids.length?ids:null);
   flows.querySelector('[data-machine-free="'+n+'"]').checked=false;
  }
  const legend=el.closest('fieldset')?.querySelector('legend');
  if(legend)legend.textContent=g.label+(selectedFor(g)===null?'：請選機型':'：機台關聯');
  problem('');
 };
 form.onsubmit=e=>{
  e.preventDefault();problem('');
  if(!plan){problem('請先修正機台清單。');return;}
  if(!clearBox.hidden&&!clear.checked){problem('請先確認清空，本筆料件不會刪掉。');return;}
  const pending=plan.groups.find(g=>selectedFor(g)===null);
  if(pending){problem('請選擇「'+pending.label+'」的機型，或只記在本筆。');return;}
  const defaultMachine=plan.groups.find(g=>g.key===select.value)?.label??'';
  if(field.value===initial&&!overrides.size&&!newModels.size&&keyOf(defaultMachine)===keyOf(previousDefault)){stop();return;}
  mutate({type:'catalog-machines',id:row.id,baseRevision,names:field.value,defaultMachine,
   choices:Object.fromEntries(overrides),...(newModels.size?{newMachineModels:Object.fromEntries(newModels)}:{})},
   ()=>msg('儲存了「'+col.label+'」。'),problem);
 };
 renderPlan();field.focus();
}
// Owner authentication currently identifies a role, not an individual. Every
// order-trash operation asks for a self-reported name/employee ID, with the
// last value prefilled on this device; never claim personal verification.
function orderActor(){
 let remembered='';try{remembered=localStorage.getItem('parts-order-trash-actor')??'';}catch{}
 const value=window.prompt('請確認操作人姓名或工號（自行填寫，非個人身分驗證）。',remembered);
 if(value===null)return null;
 const actor=value.trim();
 if(!actor||actor.length>80||/[\x00-\x1f\x7f]/u.test(actor)){msg('請填寫有效的姓名或工號。',true);return null;}
 try{localStorage.setItem('parts-order-trash-actor',actor);}catch{}
 return actor;
}
function orderTrashPanel(){
 if(!owner()||!state)return;
 const holder=$('orders-controls'),revision=state.revision,groups=removedOrderBatches(state),rows=removedOrderRows(state);
 const describe=r=>'刪除人：'+(r.actor?esc(r.actor)+(r.actorKind==='invite-bound'?'（管理者綁定）':'（自填）'):'未記錄（舊資料）')+'；刪除時間：'+esc(formatOpenedAt(r.removedAt));
 const actions=(kind,id,title,disabled=false)=>'<div class="trash-actions"><button type="button" data-trash-restore="'+kind+'" data-trash-id="'+esc(id)+'" '+(disabled?'disabled':'')+'>'+esc(title)+'</button><button type="button" class="grid-remove" data-trash-purge="'+kind+'" data-trash-id="'+esc(id)+'">永久刪除</button></div>';
 const audit=(state.orderAudit??[]).slice().reverse(),labels={'row-remove':'移除單列','row-restore':'還原單列','row-purge':'永久刪除單列','batch-remove':'刪除整單','batch-restore':'還原整單','batch-purge':'永久刪除整單'};
 holder.hidden=false;
 holder.innerHTML='<section class="grid-controls order-trash-panel" aria-label="已刪除訂單"><h3>已刪除訂單</h3><p class="hint">只限管理者。還原會找回原單號，永久刪除後無法復原。個人成員的姓名或工號由管理者預先綁定；共用管理通行碼的操作人為自填，非個人身分驗證。</p>'+
 (groups.length||rows.length?'':'<p>沒有已刪除的訂單或單列。</p>')+
 groups.map(g=>'<article class="trash-card"><strong>'+esc(orderNumberLabel(g.number))+'（整張訂單・'+g.rows.length+' 筆）</strong><p>'+describe(g.rows[0])+'</p>'+actions('batch',g.removalId,'還原'+orderNumberLabel(g.number)+'（'+g.rows.length+' 筆）')+'</article>').join('')+
 rows.map(r=>'<article class="trash-card"><strong>'+esc(orderNumberLabel(r.number))+'・單列 '+esc(r.record.name)+'</strong><p>'+describe(r)+'</p>'+(r.pendingBatch?'<p class="hint">先還原整張訂單才可還原這筆先前獨立移除的單列。</p>':'')+actions('row',r.record.id,'還原列：'+r.record.name,r.pendingBatch)+'</article>').join('')+
 '<h3>操作紀錄（含已永久刪除）</h3>'+(audit.length?'<ul class="trash-audit">'+audit.map(e=>'<li>'+esc(formatOpenedAt(e.at))+'｜'+esc(orderNumberLabel(e.number))+'（'+esc(e.count)+' 筆）｜'+esc(labels[e.action]??e.action)+'｜'+esc(e.actor)+'（'+(e.actorKind==='invite-bound'?'管理者綁定':'自填')+'；'+(e.role==='owner'?'管理者':e.role==='member'?'成員':'本機')+'）</li>').join('')+'</ul>':'<p>尚無操作紀錄。</p>')+'<button type="button" data-grid-close>關閉</button></section>';
 for(const b of holder.querySelectorAll('[data-trash-restore],[data-trash-purge]'))b.onclick=()=>{
  if(busy||!owner())return;
  const purge=!!b.dataset.trashPurge,kind=b.dataset.trashPurge??b.dataset.trashRestore,id=b.dataset.trashId;
  const g=kind==='batch'?groups.find(g=>g.removalId===id):rows.find(r=>r.record.id===id);
  if(!g)return;
  const count=kind==='batch'?g.rows.length:1,number=g.number;
  if(purge&&!window.confirm('永久刪除'+orderNumberLabel(number)+'（'+count+' 筆）？此動作無法還原，只保留最少操作紀錄。'))return;
  const actor=orderActor();if(!actor)return;
  const action={type:kind+'-'+(purge?'purge':'restore'),...(kind==='batch'?{removalId:id}:{scope:'orders',id,version:g.record.version}),baseRevision:revision,actor,...(purge?{confirmNumber:number,confirmCount:count}:{})};
  mutate(action,()=>{orderTrashPanel();msg(purge?'已永久刪除，無法還原。':'已還原。');});
 };
 holder.querySelector('[data-grid-close]').onclick=()=>{holder.innerHTML='';holder.hidden=true;};
}
function gridOptions(scope,kind,id){
 if(!owner())return;
 const holder=$(scope+'-controls'),all=layout(state,scope);
 const closePanel=()=>{holder.innerHTML='';holder.hidden=true;};
 holder.hidden=false;
 if(kind==='add'){
  const fields=state.removedFields?.[scope]??[],hidden=hiddenColumns(state,scope);
  const restore=(kind,id,title)=>'<button type="button" data-grid-restore="'+kind+'" data-grid-id="'+esc(id)+'">'+esc(title)+'</button>';
  holder.innerHTML='<section class="grid-controls field-settings" aria-label="欄位設定"><form>'+input('新欄位名稱','label','','required maxlength="30"')+
   '<button type="submit" class="primary">加入欄位</button></form>'+
   (fields.length||hidden.length?'<div class="restore-controls"><span>已移除或隱藏的欄位</span>'+
    fields.map(r=>restore('field',r.field.id,'還原欄位：'+(r.column?.label??r.field.label))).join('')+
    hidden.map(id=>restore('hidden',id,'顯示欄位：'+(all.find(x=>x.id===id)?.label??id))).join('')+'</div>':'')+
   '<button type="button" data-grid-close>關閉</button></section>';
  holder.querySelector('form').onsubmit=e=>{e.preventDefault();mutate({type:'field',scope,label:e.target.elements.label.value},()=>{closePanel();msg('已加入自訂欄位。');});};
  holder.querySelectorAll('[data-grid-restore]').forEach(b=>b.onclick=()=>{
   const id=b.dataset.gridId,baseRevision=state.revision;
   mutate(b.dataset.gridRestore==='field'?{type:'field-restore',scope,id,baseRevision}:{type:'column-visibility',scope,id,baseRevision,hidden:false},()=>{gridOptions(scope,'add');msg('已還原。');});
  });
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
   if(custom&&!window.confirm('要移除這個自訂欄位嗎？原有資料會保留，可在「欄位設定」找回。'))return;
   mutate(custom?{type:'field-remove',scope,id,baseRevision}:{type:'column-visibility',scope,id,hidden:true,baseRevision},
    ()=>{closePanel();msg(custom?'已移除欄位；可還原。':'已隱藏欄位；資料不受影響。');});
  };
 }else{
  const records=scope==='orders'?[]:state.removedParts??[];
  const fields=[],hidden=[];
  const restore=(kind,id,title)=>'<button type="button" data-grid-restore="'+kind+'" data-grid-id="'+esc(id)+'">'+esc(title)+'</button>';
  holder.innerHTML='<div class="grid-controls restore-controls" aria-label="已刪除料件"><span>已刪除料件</span>'+
   (records.length||fields.length||hidden.length?'':'<span class="hint">沒有可還原的項目。</span>')+
   records.map(r=>'<div class="trash-card"><strong>'+esc(r.record.name)+'</strong><p>'+esc(r.record.vendor??'')+' ｜ '+esc(r.record.internal??'')+'</p><div class="trash-actions">'+restore('row',r.record.id,'還原列：'+r.record.name)+'<button type="button" data-part-purge="'+esc(r.record.id)+'">永久刪除</button></div></div>').join('')+
   fields.map(r=>restore('field',r.field.id,'還原欄位：'+(r.column?.label??r.field.label))).join('')+
   hidden.map(id=>restore('hidden',id,'顯示欄位：'+(all.find(x=>x.id===id)?.label??id))).join('')+'<button type="button" data-grid-close>關閉</button></div>';
  holder.querySelectorAll('[data-part-purge]').forEach(b=>b.onclick=()=>{
   const id=b.dataset.partPurge,baseRevision=state.revision,record=records.find(x=>x.record.id===id)?.record;
   if(!record||!window.confirm('永久刪除「'+record.name+'」的料號主檔？既有訂單及其關聯圖片會保留。')||
    !window.confirm('確認永久刪除，這筆料件將無法還原？'))return;
   mutate({type:'row-purge',scope:'parts',id,baseRevision,confirmPermanent:true},()=>{gridOptions(scope,'restore');msg('已永久刪除，無法還原。');});
  });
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
 if(scope==='orders')for(const el of holder.querySelectorAll('[data-batch-id] .table-wrap'))orderScroll.set(el.closest('[data-batch-id]').dataset.batchId,el.scrollLeft);
 holder.innerHTML=table(rows,scope,view);
 if(scope==='orders'){
  for(const el of holder.querySelectorAll('[data-batch-id] .table-wrap'))el.scrollLeft=orderScroll.get(el.closest('[data-batch-id]').dataset.batchId)??0;
 }else if(holder.querySelector('.table-wrap'))holder.querySelector('.table-wrap').scrollLeft=before;
 bindHeader(scope);
 bindPhotoErrors(holder);
}
const classKinds={model:'機型',machine:'機台',module:'部位／模組'};
const classParents={model:null,machine:'model',module:'machine'};
const pathText=id=>catalogPath(state,id).map(n=>n.label).join(' › ');
const catalogOption=(value,text,selected)=>'<option value="'+esc(value)+'"'+(selected?' selected':'')+'>'+esc(text)+'</option>';
function renderCatalogTree(){
 const host=$('catalog-tree'), nodes=catalogClasses(state);
 if(catalogSelection!=='unclassified'&&!nodes.some(n=>n.id===catalogSelection))catalogSelection='';
 const path=catalogPath(state,catalogSelection), leaf=path.at(-1), linkable=leaf&&leaf.kind!=='model';
 const children=catalogSelection==='unclassified'?[]:nodes.filter(n=>n.parentId===(leaf?.id??''));
 const counts=new Map();
 for(const part of activeParts(state)){
  const ids=new Set(catalogPathsForPart(state,part).flatMap(path=>path.map(n=>n.id)));
  for(const id of ids)counts.set(id,(counts.get(id)??0)+1);
 }
 const crumb=(id,text,current)=>'<button type="button" class="catalog-crumb" data-class-pick="'+esc(id)+'" '+(current?'aria-current="page"':'')+'>'+esc(text)+'</button>';
 const cards=children.map(n=>'<article class="catalog-card-shell"><button type="button" class="catalog-card" aria-label="'+esc(n.label)+'" data-class-pick="'+esc(n.id)+'" data-class-card="'+esc(n.kind)+'">'+
  '<small>'+esc(classKinds[n.kind])+'</small><strong>'+esc(n.label)+'</strong><span>'+String(counts.get(n.id)??0)+' 筆料件　›</span></button>'+
  (owner()?'<div class="catalog-card-actions"><button type="button" aria-label="編輯 '+esc(n.label)+'" data-class-edit="'+esc(n.id)+'">編輯</button><button type="button" aria-label="移除 '+esc(n.label)+' 分類" data-class-remove="'+esc(n.id)+'">移除</button></div>':'')+'</article>').join('');
 host.innerHTML='<nav class="catalog-crumbs" aria-label="目前的分類">'+crumb('','全部料號庫',!catalogSelection)+
  path.map(n=>'<span aria-hidden="true">›</span>'+crumb(n.id,n.label,leaf.id===n.id)).join('')+
  (catalogSelection==='unclassified'?'<span aria-hidden="true">›</span>'+crumb('unclassified','未分類',true):'')+'</nav>'+
  (cards?'<div class="catalog-cards" aria-label="子分類">'+cards+'</div>':'')+
  '<div class="catalog-filters"><button type="button" id="cat-uncategorized" aria-pressed="'+(catalogSelection==='unclassified')+'">未分類</button>'+
  (linkable?'<button type="button" id="cat-reuse">連結既有料件</button>':'')+
  (owner()?'<button type="button" id="cat-create">＋ 新增分類</button>'+(leaf?'<button type="button" id="cat-manage">編輯目前分類</button>':''):'')+'</div>';
 host.querySelectorAll('[data-class-pick]').forEach(b=>b.onclick=()=>{
  const id=b.dataset.classPick;catalogSelection=id;render();
  [...host.querySelectorAll('.catalog-crumb')].find(x=>x.dataset.classPick===id)?.focus({preventScroll:true});
 });
 host.querySelectorAll('[data-class-edit]').forEach(b=>b.onclick=()=>categoryEditor(nodes.find(n=>n.id===b.dataset.classEdit)));
 host.querySelectorAll('[data-class-remove]').forEach(b=>b.onclick=()=>removeCategory(nodes.find(n=>n.id===b.dataset.classRemove)));
 $('cat-uncategorized').onclick=()=>{catalogSelection=catalogSelection==='unclassified'?'':'unclassified';render();};
 if($('cat-create'))$('cat-create').onclick=()=>categoryEditor();
 if($('cat-manage'))$('cat-manage').onclick=()=>categoryEditor(leaf);
 if($('cat-reuse'))$('cat-reuse').onclick=()=>linkExisting(leaf.id);
}
function categoryEditor(node){
 const classList=catalogClasses(state), last=catalogPath(state,catalogSelection).at(-1);
 const kind=node?.kind??({model:'machine',machine:'module',module:'module'}[last?.kind]??'model');
 const originalParent=node?.parentId??(last?.kind===classParents[kind]?last.id:last?.parentId??'');
 const editor=$('editor'), detected=node?[]:newModelMachineCandidates(state);
 const initialMachines=node?'':`<fieldset id="class-initial-machines">
  <legend>一起建立下層機台（選填）</legend>
  <p class="hint">勾選已記錄的機台，或手動輸入；兩種可一起用。只有勾選可唯一確認的未分類機台，才會一起歸入現有料件；原有分類和訂單不會搬動。</p>
  ${detected.length?input('搜尋已記錄的機台','filterMachine','','type="search" maxlength="80"'):'<p class="hint">目前沒有可勾選的既有機台。</p>'}
  <div class="catalog-links" id="class-machine-options">${detected.map(c=>
   '<label class="check" data-class-machine><input type="checkbox" name="initialMachine" value="'+esc(c.key)+'" data-label="'+esc(c.label)+'" data-eligible="'+c.partIds.length+'">'+esc(c.label)+' <small>（'+esc(c.where)+(c.partIds.length?'，可歸入 '+c.partIds.length+' 筆料件':'，只建立機台分類')+'）</small></label>').join('')}</div>
  <label>手動輸入多台機台<textarea name="manualMachineNames" maxlength="2000" placeholder="例如 A1 A2、B3，或換行分開"></textarea></label>
  <small class="hint">同一台只建立一次。名稱本身有空格時，用雙引號包住，例如「&quot;Tool A&quot;」。</small>
  <p id="class-machine-preview" class="hint" aria-live="polite"></p></fieldset>`;
 open(node?'編輯分類':'新增分類','<form id="class-editor">'+
  '<label>分類層級<select name="kind" aria-label="分類層級" '+(node?'disabled':'')+'>'+
  Object.entries(classKinds).map(([k,v])=>catalogOption(k,v,k===kind)).join('')+'</select></label>'+
  '<label id="class-parent-label">上層分類<select name="parentId"></select></label>'+
  input('分類名稱','className',node?.label??'','required maxlength="80"')+initialMachines+
  '<div class="form-actions"><button type="submit" class="primary">儲存分類</button>'+
  (node?'<button type="button" data-class-order="-1">往前排</button><button type="button" data-class-order="1">往後排</button><button type="button" id="class-remove">移除這個分類</button>':'')+
  '</div></form>');
 const form=$('class-editor'), k=form.elements.kind, parent=form.elements.parentId;
 const parents=(selected)=>{
  const allowed=classParents[k.value];
  $('class-parent-label').hidden=!allowed;parent.disabled=!allowed;parent.required=!!allowed;
  parent.innerHTML=catalogOption('',allowed?'請選上層分類':'不需選擇',!selected)+classList.filter(n=>n.kind===allowed).map(n=>catalogOption(n.id,pathText(n.id),n.id===selected)).join('');
 };
 const initialPanel=$('class-initial-machines'), manual=form.elements.manualMachineNames;
 const preview=()=>{
  if(!initialPanel)return;
  const status=$('class-machine-preview');manual.setCustomValidity('');
  try{
   const selected=[...form.querySelectorAll('[name="initialMachine"]:checked')];
   const chosen=selected.map(el=>el.dataset.label), linked=selected.reduce((sum,el)=>sum+Number(el.dataset.eligible),0);
   const names=[...new Map([...chosen,...splitNewModelMachineNames(manual.value)]
    .map(name=>[name.normalize('NFKC').trim().toLowerCase(),name])).values()];
   if(names.length>25)throw Error('勾選與輸入合計每次最多 25 台機台。');
   status.textContent=names.length?'將建立 '+names.length+' 台：'+names.join('、')+'；歸入 '+linked+' 筆既有料件。':'';
  }catch(err){
   manual.setCustomValidity(err.message);status.textContent=err.message;
  }
 };
 const transition=selected=>{
  parents(selected);
  if(initialPanel){initialPanel.hidden=k.value!=='model';initialPanel.disabled=k.value!=='model';}
 };
 if(initialPanel){
  manual.oninput=preview;
  initialPanel.addEventListener('change',preview);
  const search=form.elements.filterMachine;
  if(search)search.oninput=()=>{
   const q=search.value.normalize('NFKC').trim().toLowerCase();
   for(const label of initialPanel.querySelectorAll('[data-class-machine]')){
    label.hidden=!!q&&!label.textContent.normalize('NFKC').toLowerCase().includes(q);
   }
  };
 }
 transition(originalParent);k.onchange=()=>transition('');
 form.onsubmit=e=>{
  e.preventDefault();
  if(!node){
   const data=new FormData(form);
   const machines=k.value==='model'&&initialPanel?{
    knownMachineKeys:data.getAll('initialMachine'),manualMachineNames:String(data.get('manualMachineNames')??''),
   }:{};
   mutate({type:'catalog-class',op:'create',kind:k.value,parentId:parent.value,label:form.elements.className.value,...machines,baseRevision:state.revision},
    ()=>{close();msg('已新增分類。');});return;
  }
  const label=form.elements.className.value, parentId=parent.value;
  const changedParent=parentId!==node.parentId&&node.kind!=='model';
  if(changedParent&&label.trim()!==node.label)return fail('請先儲存改名，再單獨移動上層分類。');
  mutate({type:'catalog-class',op:changedParent?'move':'rename',id:node.id,parentId,label,baseRevision:state.revision},()=>{close();msg('已更新分類及既有料件關聯。');});
 };
 for(const b of editor.querySelectorAll('[data-class-order]'))b.onclick=()=>mutate({type:'catalog-class',op:'reorder',id:node.id,direction:Number(b.dataset.classOrder),baseRevision:state.revision},()=>{close();msg('已調整分類順序。');});
 if(node)$('class-remove').onclick=()=>removeCategory(node);
}
function removeCategory(node){
 const ids=catalogBranchIds(state,node.id);
 const affected=activeParts(state).filter(p=>catalogPathsForPart(state,p).some(path=>path.some(n=>ids.has(n.id)))).length;
 const detail=ids.size>1?'（含 '+(ids.size-1)+' 個下層分類）':'';
 if(!window.confirm('移除「'+pathText(node.id)+'」'+detail+'？會解除 '+affected+' 筆料件在這一支的歸類，但不會刪除料件或訂單。其他關聯保留。'))return;
 mutate({type:'catalog-class',op:'remove-tree',id:node.id,baseRevision:state.revision},()=>{close();msg('已移除分類；料件和訂單都保留。');});
}

function linkExisting(classId){
 open('連結既有料件','<p class="hint">'+esc(pathText(classId))+'。搜尋整個料號庫，選中後只加關聯，不建立副本。</p>'+
  input('料號或品名','reuse-search','','type="search" maxlength="120"')+
  '<div id="reuse-results" aria-live="polite"></div>');
 const prompt=$('editor').querySelector('[name="reuse-search"]'), out=$('reuse-results');
 prompt.oninput=()=>{
  const hits=catalogOffers(state,prompt.value);
  out.innerHTML=hits.length?hits.map(p=>{
   const linked=p.classIds?.includes(classId);
   const note=[p.vendor&&'廠商料號 '+p.vendor,p.internal&&'台積料號 '+p.internal,p.name,p.machine,(catalogUnitCents(p)===null?'未填單價':'NT$ '+fmt(p.cents))].filter(Boolean).join('｜');
   return '<button type="button" class="catalog-offer" data-reuse="'+esc(p.id)+'" '+(linked?'disabled':'')+'>'+esc(note)+(linked?'（已關聯）':'')+'</button>';
  }).join(''):'<p class="hint">'+(prompt.value.trim().length<2?'請至少輸入兩個字或數字。':'沒有找到相符料件，可用「新增料件」。')+'</p>';
 };
 out.onclick=e=>{
  const b=e.target.closest('[data-reuse]');if(!b||busy)return;
  mutate({type:'catalog-links',id:b.dataset.reuse,mode:'add',classIds:[classId],baseRevision:state.revision},()=>{close();msg('已連結既有料件，沒有新增重複的料號。');});
 };
 prompt.oninput();prompt.focus();
}
function editPartLinks(id){
 const p=state.parts.find(x=>x.id===id);if(!p)return;
 const nodes=catalogClasses(state), paths=catalogPathsForPart(state,p);
 const chosen=new Set(Array.isArray(p.classIds)?p.classIds:paths.map(path=>path.at(-1)).filter(n=>n.kind==='machine').map(n=>n.id));
 const matches=[...new Set(paths.map(path=>path[0]?.id).filter(Boolean))];
 const models=nodes.filter(n=>n.kind==='model');
 const model=catalogPath(state,catalogSelection)[0]?.id??(matches.length===1?matches[0]:models.length===1?models[0].id:'');
 const checked=nodes.filter(n=>n.kind!=='model').map(n=>'<label class="check" data-link-root="'+esc(catalogPath(state,n.id)[0]?.id??'')+'"><input type="checkbox" name="classId" value="'+esc(n.id)+'" '+(chosen.has(n.id)?'checked':'')+'>'+esc(pathText(n.id))+'</label>').join('');
 open('適用機台／模組','<p>'+esc(p.name)+'｜'+esc(p.vendor||p.internal)+'</p><form id="part-links-form">'+
  (models.length?'<label>機型<select name="modelId">'+catalogOption('','全部機型',!model)+models.map(n=>catalogOption(n.id,n.label,n.id===model)).join('')+'</select></label>':'')+
  '<p class="hint">已建立的機台及各自部位／模組（勾選適用的分類）：</p><div class="catalog-links">'+(checked||'<p class="hint">目前尚未建立機台或模組。</p>')+'</div>'+
  (owner()&&models.length?'<div id="known-machines"></div><label>直接輸入多台機台<textarea name="machineNames" maxlength="2000" placeholder="如 A1、A2，或用空格、逗號、換行分開"></textarea><small id="machine-preview" class="hint" aria-live="polite"></small></label>':'')+
  '<label>共用備註<textarea name="compatibilityNote" maxlength="500" placeholder="哪些機台或部位可共用、使用條件等">'+esc(p.compatibilityNote??'')+'</textarea></label>'+
  '<p class="hint">設錯了就取消勾選，再按「儲存關聯」。也可清除全部，料件與預設下單機台都會保留。</p>'+
  '<div class="form-actions"><button type="button" id="links-clear">取消全部勾選</button><button type="button" id="links-auto">依機台自動歸類</button>'+
  '<button type="submit" class="primary">儲存關聯</button></div></form>');
 const modelPicker=$('part-links-form').elements.modelId,known=$('known-machines');
 const refreshCandidates=()=>{
  const selected=modelPicker?.value??'';
  for(const row of $('part-links-form').querySelectorAll('[data-link-root]'))row.hidden=!!selected&&row.dataset.linkRoot!==selected&&!row.querySelector('input').checked;
  if(!known)return;
  const list=catalogMachineCandidates(state,selected).filter(c=>!c.id);
  known.innerHTML=list.length?'<p class="hint">已記錄但尚未加入此機型的機台（勾選才加入）：</p>'+list.map(c=>'<label class="check"><input type="checkbox" name="knownMachine" value="'+esc(c.label)+'">'+esc(c.label)+'</label>').join(''):'';
 };
 if(modelPicker)modelPicker.onchange=refreshCandidates;
 refreshCandidates();
 const machineEntry=$('part-links-form').elements.machineNames;
 if(machineEntry){const preview=()=>{const names=splitMachineNames(machineEntry.value);$('machine-preview').textContent=names.length?'辨識到 '+names.length+' 台：'+names.join('、'):'';};machineEntry.oninput=preview;preview();}
 $('links-clear').onclick=()=>{$('part-links-form').querySelectorAll('[name="classId"], [name="knownMachine"]').forEach(x=>x.checked=false);const draft=$('part-links-form').elements.machineNames;if(draft){draft.value='';draft.oninput?.();}};
 $('links-auto').onclick=()=>mutate({type:'catalog-links',id,mode:'automatic',baseRevision:state.revision},()=>{close();msg('已恢復依機台自動歸類。');});
 $('part-links-form').onsubmit=e=>{
  e.preventDefault();const data=new FormData(e.target);
  const machineNames=[...data.getAll('knownMachine'),String(data.get('machineNames')??'').trim()].filter(Boolean).join('、'), modelId=data.get('modelId');
  mutate({type:'catalog-links',id,mode:'replace',classIds:data.getAll('classId'),compatibilityNote:String(data.get('compatibilityNote')??''),...(machineNames?{modelId,machineNames}:{}),baseRevision:state.revision},()=>{close();msg('已儲存適用機台及模組。');});
 };
}
function hasOrderFilters(){return !!($('order-from').value||$('order-to').value||$('search').value.trim()||selectedOrderStatus!=='all');}
function render(){
 $('catalog-import-button').hidden=!owner();
 $('machine-list').innerHTML=[...new Set(state.parts.flatMap(p=>[p.machine,...catalogMachineLabels(state,p)]).concat(state.orders.map(o=>o.machine)).filter(Boolean))].map(x=>'<option value="'+esc(x)+'">').join('');
 $('machine-model-list').innerHTML=[...new Set([...catalogClasses(state).filter(c=>c.kind==='model').map(c=>c.label),...state.orders.map(o=>o.machineModel),...state.parts.map(p=>p.machineModel)].filter(Boolean))].map(x=>'<option value="'+esc(x)+'">').join('');
 const codes=new Map();
 for(const p of state.parts)for(const k of ['vendor','internal'])if(p[k]){
  const key=p[k].trim().normalize('NFKC').toUpperCase();
  const entry=codes.get(key)??{code:p[k],names:new Set(),parts:new Set()};
  entry.names.add(label(k));entry.parts.add(p);codes.set(key,entry);
 }
 $('part-list').innerHTML=[...codes.values()].map(x=>'<option value="'+esc(x.code)+'">'+esc([...x.names].join('／')+'：'+(x.parts.size===1?[...x.parts][0].name:x.parts.size+' 筆可選料件'))+'</option>').join('');
 const allOrders=orderBatches(state),allReceived=allOrders.filter(g=>g.rows.every(o=>o.received)).length;
 const statuses={all:allOrders.length,open:allOrders.length-allReceived,received:allReceived};
 for(const button of $('order-status').querySelectorAll('[data-order-status]')){
  const value=button.dataset.orderStatus;button.setAttribute('aria-pressed',String(value===selectedOrderStatus));button.querySelector('span').textContent=statuses[value];
 }
 const from=$('order-from').value,to=$('order-to').value,query=$('search').value,arrival=selectedOrderStatus;
 const nextFilter=JSON.stringify([from,to,query,arrival]);
 if(filterSignature!==nextFilter){filterSignature=nextFilter;searchBatchFold.clear();searchPeriodFold.clear();}
 $('order-filter-error').hidden=!(from&&to&&from>to);
 renderTable([],'orders',{groups:filterOrderBatches(state,{from,to,query,orderArrival:arrival}),filtering:!!(from||to||query.trim()||arrival!=='all')});
 const partQuery=$('part-search').value;
 const fuzzy=new Set(catalogOffers(state,partQuery,state.parts.length).map(o=>o.id));
 const ps=state.parts.filter(p=>catalogInClass(state,p,catalogSelection)&&(!partQuery||fuzzy.has(p.id)||matching([p.name,p.compatibilityNote,p.machineModel,p.machine,p.vendor,p.internal,...catalogMachineLabels(state,p),...catalogPathsForPart(state,p).flatMap(path=>path.map(n=>n.label)),...Object.values(p.custom??{})],partQuery)));
 renderCatalogTree();
 renderTable(ps,'parts');
}
async function refresh(){const r=await fetch('/api/state');if(!r.ok)throw Error('無法讀取訂單。');state=await r.json();await loadPhotoIds();render();}
async function mutate(a,then,presentError){
 if(busy)return; busy=true;msg('');
 const locked=[...document.querySelectorAll('input[data-arrival]:not(:disabled), #editor button:not(:disabled), .cell-form button:not(:disabled), .grid-controls button:not(:disabled), #orders-draft button:not(:disabled), #parts-draft button:not(:disabled)')];
 locked.forEach(el=>el.disabled=true);
 try{
  if(!await webRelease.check({force:true}))return;
  const r=await fetch('/api/state',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(a)});
  const out=await r.json();if(!r.ok)throw Error(out.error||'儲存失敗。');
  state=out;render();busy=false;then?.();
 }catch(e){if(presentError)presentError(e.message);else if($('editor').open)fail(e.message);else {msg(e.message,true);await refresh().then(()=>{if($('orders-controls').querySelector('.order-trash-panel'))orderTrashPanel();}).catch(()=>{});}}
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
 const path=catalogPath(state,catalogSelection), leaf=path.at(-1), chosen=leaf&&leaf.kind!=='model'?leaf.id:'';
 const cells=fields({
  machineModel:l=>input(l,'machineModel','','list="machine-model-list" maxlength="120"'),
  machine:l=>input(l+'（可自行輸入）','machine',path.find(n=>n.kind==='machine')?.label??'','list="machine-list" required maxlength="120"'),
  name:l=>input(l,'name','','required maxlength="120"'),
  vendor:l=>input(l,'vendor','','maxlength="120"'),
  internal:l=>input(l,'internal','','maxlength="120"'),
  unitCents:l=>input(l+'（NT$）','price','','inputmode="decimal" required')
 },{},'parts');
 host.innerHTML='<form id="part-form" aria-label="新增料件列"><div class="table-wrap"><div class="catalog-entry">'+cells+
  '</div></div><div class="form-actions"><span class="hint">兩種料號至少填一種。已知機台會帶出機型；同名時請填機型或手動選分類。改單價不影響舊訂單。</span><button type="button" data-draft-cancel>取消新增</button><button type="submit" class="primary">儲存料件</button></div></form>';
 const close=()=>{host.hidden=true;host.replaceChildren();};
 host.querySelector('[data-draft-cancel]').onclick=close;
 host.querySelector('form').onsubmit=e=>{e.preventDefault();mutate({type:'part',...values(e.target,'parts'),...(chosen?{classId:chosen}:{})},()=>{close();msg('料件已儲存。');});};
 host.querySelector('input')?.focus();
}
const blank=(p)=>({machineModel:p?.machineModel??'',key:p?.vendor||p?.internal||'',offerId:p?.id||'',machine:purchaseDefaultMachine(p),orderName:'',orderPrice:'',qty:'1',custom:{},eta:'',mr:'',po:''});
let draftBatch,draftNote='';
function begin(p,batchId){
 tab('orders');
 if(draft){$('orders-draft').scrollIntoView({block:'nearest'});return;}
 draft=[blank(p)];draftBatch=batchId;draftNote='';orderForm();$('orders-draft').querySelector('[name=key]')?.focus();
}
function endDraft(){
 draft=null;draftBatch=undefined;draftNote='';const host=$('orders-draft');host.hidden=true;host.replaceChildren();
}
function selectedOffer(r,offers=lookupOffers(state,r.key)){
 return offers.length===1?offers[0]:offers.find(o=>o.id===r.offerId);
}
function selectedCents(r,p){
 const cents=catalogUnitCents(p);
 if(cents!==null)return cents;
 if(!p||!r.orderPrice.trim())return null;
 try{return money(r.orderPrice);}catch{return null;}
}
function sum(r,p=selectedOffer(r)){
 const unit=selectedCents(r,p),qty=Number(r.qty),c=unit===null?null:qty*unit;
 return p&&/^\d{1,6}$/.test(r.qty)&&qty>0&&Number.isSafeInteger(c)&&c<=1e14?c:null;
}
function linePreview(i){
 const r=draft[i], offers=lookupOffers(state,r.key),p=selectedOffer(r,offers),fs=$('orders-draft').querySelector('[data-row="'+i+'"]');
 const box=fs.querySelector('.offer-picker'), option=box.querySelector('select');
 const suggestions=offers.length?offers:catalogOffers(state,r.key);
 box.hidden=offers.length===1||!suggestions.length;option.disabled=box.hidden;
 if(!box.hidden){
  const signature=suggestions.map(o=>o.id).join(',');
  if(option.dataset.options!==signature){
   option.replaceChildren(new Option('請選擇，不會自動下單',''));
   for(const o of suggestions)option.append(new Option([label('vendor')+' '+(o.vendor||'未填'),label('internal')+' '+(o.internal||'未填'),o.name||'未填品名',catalogUnitCents(o)===null?'未填單價':'NT$ '+fmt(o.cents),o.machine].join('｜'),o.id));
   option.dataset.options=signature;
  }
  option.value=r.offerId;
 }
 fs.querySelector('.match').textContent=p?(p.name||'未填品名')+' · '+(catalogUnitCents(p)===null?'未填單價':'NT$ '+fmt(p.cents)):offers.length>1?'這個料號對應多筆供應料件；請選一筆。':suggestions.length?'找到可能的料件，請選一筆。':r.key.trim()?'找不到相符料號，請先到料號庫新增。':'可輸入'+label('vendor')+'或'+label('internal')+'。';
 const codes=fs.querySelector('.matched-codes');codes.replaceChildren();
 if(p)for(const c of layout(state).filter(c=>['vendor','internal'].includes(c.id))){
  const span=document.createElement('span');span.textContent=c.label+'：'+(p[c.id]||'—');codes.append(span);
 }
 const name=fs.querySelector('[name="orderName"]'), price=fs.querySelector('[name="orderPrice"]');
 name.parentElement.hidden=!p||!!p.name;name.disabled=name.parentElement.hidden;
 price.parentElement.hidden=!p||catalogUnitCents(p)!==null;price.disabled=price.parentElement.hidden;
 const subtotal=sum(r,p);
 fs.querySelector('.subtotal').textContent=subtotal===null?'這筆小計：—':'這筆小計：NT$ '+fmt(subtotal);
 const sums=draft.map(v=>sum(v)),prior=orderBatches(state).find(b=>b.id===draftBatch)?.totalCents??0;
 $('batch-total').textContent=(draftBatch?'追加後本單合計：':'本單合計：')+(sums.includes(null)?'等單價和數量填完':'NT$ '+fmt(sums.reduce((a,b)=>a+b,prior)));
}
function orderForm(activeIndex){
 const host=$('orders-draft');host.hidden=false;
 const before=host.querySelector('.table-wrap')?.scrollLeft??0;
 host.innerHTML='<form id="order-form" aria-label="新增訂單列"><p class="hint">'+(draftBatch?'加到這張單。':'正在開一張新單。')+'先輸入料號帶出品名、單價及預設機台。</p>'+
 '<div class="table-wrap" role="region" aria-label="新增訂單表格（可水平捲動）" tabindex="0"><table><thead><tr>'+
 [label('machineModel'),'料號先選',label('name')+'／'+label('unitCents'),label('machine'),label('qty'),'本列小計','其他資料','操作'].map(x=>'<th scope="col">'+esc(x)+'</th>').join('')+
 '</tr></thead><tbody>'+draft.map((r,i)=>'<tr data-row="'+i+'"><td>'+input(label('machineModel'),'machineModel',r.machineModel,'list="machine-model-list" maxlength="120"')+'</td><td>'+input('料號','key',r.key,'list="part-list" required maxlength="120"')+
 '<label class="offer-picker" hidden>選擇供應料件<select name="offerId" aria-label="選擇供應料件"></select></label></td><td><p class="match"></p><div class="matched-codes"></div>'+input('本單品名','orderName',r.orderName,'maxlength="120"')+input('本單單價（NT$）','orderPrice',r.orderPrice,'inputmode="decimal"')+'</td><td>'+
 input(label('machine')+'（可改）','machine',r.machine,'list="machine-list" maxlength="120"')+'</td><td>'+
 input(label('qty'),'qty',r.qty,'type="number" min="1" max="999999" step="1" required')+'</td><td><span class="subtotal"></span></td><td><details '+
 (r.eta||r.mr||r.po||Object.values(r.custom).some(Boolean)?'open':'')+'><summary>更多欄位</summary><div class="form-grid">'+details(r)+'</div></details></td>'+
 '<td>'+(draft.length>1?'<button type="button" data-remove="'+i+'">移除這列</button>':'—')+'</td></tr>').join('')+
 '</tbody></table></div>'+(!draftBatch?'<label class="order-draft-note">開單備註（可填姓名、用途或進度）<textarea name="batchNote" maxlength="300" rows="2">'+esc(draftNote)+'</textarea></label>':'')+'<p id="draft-error" role="alert" hidden></p><div class="form-actions"><button type="button" id="add-row">＋ 新增一列</button>'+
 '<output id="batch-total"></output><button type="button" id="cancel-draft">取消新增</button><button type="submit" class="primary">儲存訂單</button></div></form>';
 host.querySelector('.table-wrap').scrollLeft=before;
 const failDraft=message=>{const n=$('draft-error');n.textContent=message;n.hidden=false;};
 draft.forEach((_,i)=>linePreview(i));
 const form=$('order-form');
 form.oninput=e=>{
  if(e.target.name==='batchNote'){draftNote=e.target.value;return;}
  const fs=e.target.closest('[data-row]');if(!fs||!e.target.name)return;
  const i=Number(fs.dataset.row),r=draft[i],k=e.target.name;
  if(k==='key'||k==='offerId'){
   const priorOffer=selectedOffer(r)?.id;
   if(k==='key'){
    if(r.key.trim().normalize('NFKC').toUpperCase()!==e.target.value.trim().normalize('NFKC').toUpperCase())r.offerId='';
    r.key=e.target.value;
   }else{
    if(!lookupOffers(state,r.key).length){
     const suggestion=catalogOffers(state,r.key).find(o=>o.id===e.target.value);
     if(suggestion){r.key=suggestion.vendor||suggestion.internal;fs.querySelector('[name="key"]').value=r.key;}
    }
    r.offerId=e.target.value;
   }
   const p=selectedOffer(r);
   if(priorOffer!==p?.id){r.orderName='';r.orderPrice='';fs.querySelector('[name="orderName"]').value='';fs.querySelector('[name="orderPrice"]').value='';}
   if(!r.machineModelOverride){r.machineModel=p?.machineModel??'';fs.querySelector('[name="machineModel"]').value=r.machineModel;}
   if(!r.machineOverride){r.machine=purchaseDefaultMachine(p);fs.querySelector('[name="machine"]').value=r.machine;}
  }else if(k.startsWith('custom-'))r.custom[k.slice(7)]=e.target.value;
  else {r[k]=e.target.value;if(k==='machine')r.machineOverride=!!r.machine.trim();if(k==='machineModel')r.machineModelOverride=!!r.machineModel.trim();}
  linePreview(i);
 };
 form.onchange=e=>{if(e.target.name==='offerId')form.oninput(e);};
 $('add-row').onclick=()=>{if(draft.length>=30){failDraft('一次最多新增 30 列。');return;}draft.push(blank());orderForm(draft.length-1);};
 $('cancel-draft').onclick=endDraft;
 form.querySelectorAll('[data-remove]').forEach(b=>b.onclick=()=>{draft.splice(Number(b.dataset.remove),1);orderForm();});
 if(activeIndex!=null)form.querySelector('[data-row="'+activeIndex+'"] [name=key]')?.focus();
 form.onsubmit=e=>{
  e.preventDefault();const rows=[];
  for(const [i,r] of draft.entries()){
   const offers=lookupOffers(state,r.key),p=selectedOffer(r,offers);
   if(!p)return failDraft('第 '+(i+1)+' 列：'+(offers.length?'請選擇供應料件再儲存。':'料號還未對應，請確認或先新增料件。'));
   if(!r.machine.trim()&&!purchaseDefaultMachine(p))return failDraft('第 '+(i+1)+' 列：這張訂單要填機台。');
   if(!p.name&&!r.orderName.trim())return failDraft('第 '+(i+1)+' 列：這張訂單要填品名。');
   if(selectedCents(r,p)===null)return failDraft('第 '+(i+1)+' 列：這張訂單要填有效的實際單價。');
   rows.push({...r,partId:p.id,offerRevision:{cents:p.cents,machine:p.machine,vendor:p.vendor,internal:p.internal,name:p.name}});
  }
  mutate({type:'create',rows,...(draftBatch?{batchId:draftBatch}:{batchNote:draftNote})},()=>{endDraft();tab('orders');msg('已新增 '+rows.length+' 筆訂單。');},failDraft);
 };
}
$('new-top').onclick=()=>state&&begin();
$('part-button').onclick=()=>state&&addPartRow();
$('field-button').onclick=()=>state&&gridOptions('orders','add');
$('part-field-button').onclick=()=>state&&gridOptions('parts','add');
$('orders-trash').onclick=orderTrashPanel;
$('parts-restore').onclick=()=>state&&gridOptions('parts','restore');
const openMaterial=async(batchId='')=>{
 if(!state||busy)return;
 if(!await webRelease.check())return;
 try{const {materialSheet}=await import('./material-ui.mjs');await refresh();if(batchId&&!orderBatches(state).some(g=>g.id===batchId))return msg('找不到要匯入的訂單。',true);materialSheet({state,open,close,fail,msg,mutate,editor:$('editor'),esc,batchId});}
 catch(e){msg(e.message,true);}
};

$('material-import-button').onclick=()=>openMaterial();
$('catalog-import-button').onclick=async()=>{
 if(!state||busy||!owner()||!await webRelease.check())return;
 try{const {catalogImportSheet}=await import('./catalog-import-ui.mjs');await refresh();catalogImportSheet({state,open,close,fail,msg,mutate,editor:$('editor'),esc});}
 catch(e){msg(e.message,true);}
};
async function offerOrderWorkbook(batchId=''){
 if(!state||busy||!await webRelease.check())return;
 try{
  const {workbookForOrders,xlsxOrderMime}=await import('./order-export.mjs');
  const filters={from:$('order-from').value,to:$('order-to').value,query:$('search').value,orderArrival:selectedOrderStatus};
  open('匯出訂單 Excel',(batchId?
    '<p class="hint">整張訂單會匯出，包含目前篩選沒顯示的列。</p>':
    '<label>匯出範圍<select id="order-export-scope"><option value="filtered">目前篩選結果</option><option value="all">全部訂單</option></select></label>')+
    '<p class="hint">包含目前可見欄位、開單時間與小計。檔案直接儲存在你的裝置。</p>'+
    '<div class="form-actions"><button type="button" id="order-export-cancel">取消</button><button type="button" class="primary" id="order-export-download">下載 .xlsx</button></div>');
  $('order-export-cancel').onclick=close;
  $('order-export-download').onclick=()=>{
   try{
    const {bytes,filename,rowCount}=workbookForOrders(state,{scope:batchId?'batch':$('order-export-scope').value,filters,batchId});
    const url=URL.createObjectURL(new Blob([bytes],{type:xlsxOrderMime}));
    const anchor=document.createElement('a');anchor.href=url;anchor.download=filename;document.body.append(anchor);
    anchor.click();anchor.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);close();msg('已產生 '+rowCount+' 筆訂單的 Excel。');
   }catch(e){fail(e.message);}
  };
 }catch(e){msg(e.message,true);}
}
$('order-export-button').onclick=()=>offerOrderWorkbook();


for(const scope of ['orders','parts']){
 $(scope).onclick=e=>{
  const b=e.target.closest('button');if(!b||busy)return;
  if(b.dataset.photoView){showPhoto(b.dataset.photoView,false);return;}
  if(b.dataset.photoEdit){showPhoto(b.dataset.photoEdit,true);return;}
  if(b.dataset.cell){startCell(scope,b);return;}
  if(b.dataset.colEdit){gridOptions(scope,'edit',b.dataset.colEdit);return;}
  if(b.dataset.periodToggle){
   const id=b.dataset.periodToggle;
   (hasOrderFilters()?searchPeriodFold:periodFold).set(id,b.getAttribute('aria-expanded')==='true');
   render();
   [...$('orders').querySelectorAll('[data-period-toggle]')].find(x=>x.dataset.periodToggle===id)?.focus({preventScroll:true});
   return;
  }
  if(b.dataset.batchToggle){
   const id=b.dataset.batchToggle;
   (hasOrderFilters()?searchBatchFold:batchFold).set(id,b.getAttribute('aria-expanded')==='true');render();
   [...$('orders').querySelectorAll('[data-batch-toggle]')].find(x=>x.dataset.batchToggle===id)?.focus({preventScroll:true});
   return;
  }
  if(b.dataset.batchRemove){
   if(!orderRemoveAllowed())return;
   const group=numberedOrderBatches(state).find(g=>g.id===b.dataset.batchRemove);
   if(!group||!window.confirm('刪除'+orderNumberLabel(group.number)+'（'+group.rows.length+' 筆）？會移除整張訂單，包括篩選未顯示的列；'+(owner()?'可在「已刪除訂單」找回。':'可請管理者還原。')+'料號庫與其他訂單不受影響。'))return;
   const actor=owner()?orderActor():null;if(owner()&&!actor)return;
   mutate({type:'batch-remove',batchId:group.id,baseRevision:state.revision,...(actor?{actor}:{})},()=>msg(owner()?'已刪除整張訂單，可還原。':'已刪除整張訂單，可請管理者還原。'));return;
  }
  if(b.dataset.batchNote){editBatchNote(b,b.dataset.batchNote);return;}
  if(b.dataset.batchImport){openMaterial(b.dataset.batchImport);return;}
  if(b.dataset.batchExport){offerOrderWorkbook(b.dataset.batchExport);return;}
  if(b.dataset.batchAdd){begin(undefined,b.dataset.batchAdd);return;}
  if(b.dataset.partLinks){editPartLinks(b.dataset.partLinks);return;}
  if(b.dataset.use){begin(activeParts(state).find(x=>x.id===b.dataset.use));return;}
  if(b.dataset.removeRecord&&(scope==='orders'?orderRemoveAllowed():owner())){
   const row=getRows(scope).find(x=>x.id===b.dataset.removeRecord);
   if(!row||!window.confirm('移除這一列？'+(scope==='orders'&&!owner()?'可請管理者還原。':'可在「'+(scope==='orders'?'已刪除訂單':'已刪除料件')+'」找回。')+'不會永久刪除。'))return;
   const actor=scope==='orders'&&owner()?orderActor():null;if(scope==='orders'&&owner()&&!actor)return;
   mutate({type:'row-remove',scope,id:row.id,version:row.version,baseRevision:state.revision,...(actor?{actor}:{})},()=>msg(scope==='orders'&&!owner()?'已移除一列，可請管理者還原。':'已移除一列，可還原。'));
  }
 };
}
$('orders').onchange=e=>{
 const id=e.target.dataset.arrival;if(!id||busy)return;
 const row=activeOrders(state).find(o=>o.id===id);if(!row)return;
 mutate({type:'edit-row',id,version:row.version,patch:{received:e.target.checked}},()=>msg('到料狀態已更新。'));
};
$('order-status').onclick=e=>{const b=e.target.closest('[data-order-status]');if(!state||!b)return;selectedOrderStatus=b.dataset.orderStatus;render();};
for(const k of ['search','order-from','order-to'])$(k).oninput=()=>{batchFold.clear();if(state)render();};
$('part-search').oninput=()=>state&&render();
document.addEventListener('parts-member-profile-changed',()=>refresh().catch(e=>msg(e.message,true)));
sharingGate().then(allowed=>{if(allowed)return refresh();}).catch(e=>msg(e.message,true));
