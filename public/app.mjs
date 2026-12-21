import {lookup} from './model.mjs';
import {sharingGate} from './sharing.mjs';
let state,draft=null,busy=false;
const $=id=>document.getElementById(id);
const esc=v=>String(v??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
const fmt=n=>Number(n/100).toLocaleString('zh-TW',{maximumFractionDigits:2,minimumFractionDigits:2});
const input=(label,name,val='',attrs='')=>'<label>'+esc(label)+'<input name="'+name+'" value="'+esc(val)+'" '+attrs+'></label>';
const custom=(values={})=>state.fields.map(f=>input(f.label,'custom-'+f.id,values[f.id],'maxlength="500"')).join('');
const details=(o={})=>input('預計交期','eta',o.eta,'type="date"')+input('MR 單號','mr',o.mr,'maxlength="120"')+input('PO 單號','po',o.po,'maxlength="120"')+custom(o.custom);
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
 $('part-list').innerHTML=state.parts.flatMap(p=>[p.vendor,p.internal].filter(Boolean).map(n=>'<option value="'+esc(n)+'">'+esc(p.name)+'</option>')).join('');
 const os=state.orders.filter(o=>matching([o.name,o.machine,o.vendor,o.internal,o.mr,o.po,...Object.values(o.custom??{})],$('search').value)&&($('filter').value==='all'||o.received===($('filter').value==='received')));
 $('orders').innerHTML=os.length?os.map(o=>
  '<article class="item '+(o.received?'received':'')+'"><div class="item-head"><div><h3>'+esc(o.name)+'</h3><p>'+esc(o.machine)+' · 廠商 '+esc(o.vendor||'—')+' · 台積 '+esc(o.internal||'—')+'</p></div><strong class="total">NT$ '+fmt(o.totalCents)+'</strong></div>'+
  '<dl>'+[['數量',o.qty],['單價','NT$ '+fmt(o.unitCents)],['預計交期',o.eta||'未確認'],['MR 單號',o.mr||'—'],['PO 單號',o.po||'—'],...state.fields.map(f=>[f.label,o.custom?.[f.id]||'—'])].map(([k,v])=>'<div><dt>'+esc(k)+'</dt><dd>'+esc(v)+'</dd></div>').join('')+'</dl>'+
  '<div class="item-foot"><label class="check"><input type="checkbox" data-arrival="'+o.id+'" '+(o.received?'checked':'')+'> 已到料</label><button data-edit="'+o.id+'">編輯追蹤</button></div></article>').join(''):'<div class="empty">沒有符合的訂單。用「新增訂單」開始記錄。</div>';
 const ps=state.parts.filter(p=>matching([p.name,p.machine,p.vendor,p.internal],$('part-search').value));
 $('parts').innerHTML=ps.length?ps.map(p=>'<article class="item"><div class="item-head"><div><h3>'+esc(p.name)+'</h3><p>'+esc(p.machine)+' · 廠商 '+esc(p.vendor||'—')+' · 台積 '+esc(p.internal||'—')+'</p></div><strong class="total">NT$ '+fmt(p.cents)+'</strong></div><div class="item-foot"><button data-part-edit="'+p.id+'">編輯料件</button><button class="primary" data-use="'+p.id+'">帶入訂單</button></div></article>').join(''):'<div class="empty">找不到符合的料件。</div>';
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
function values(form){
 const o=Object.fromEntries(new FormData(form));
 o.custom=Object.fromEntries(state.fields.map(f=>[f.id,o['custom-'+f.id]||'']));return o;
}
const controls=(label)=>'<div class="form-actions"><button type="submit" class="primary">'+label+'</button></div>';
function partForm(p={}){
 open(p.id?'編輯料件':'新增料件','<form id="part-form"><div class="form-grid">'+
 input('機台（可自行輸入）','machine',p.machine,'list="machine-list" required maxlength="120"')+input('品名','name',p.name,'required maxlength="120"')+
 input('廠商料號','vendor',p.vendor,'maxlength="120"')+input('台積料號','internal',p.internal,'maxlength="120"')+
 input('單價（NT$）','price',p.cents==null?'':(p.cents/100).toFixed(2),'inputmode="decimal" required')+'</div><p class="hint">兩種料號至少填一種。調整單價只會影響新訂單。</p>'+controls('儲存料件')+'</form>');
 const baseRevision=state.revision; $('part-form').onsubmit=e=>{e.preventDefault();mutate({type:'part',id:p.id,baseRevision,...values(e.target)},()=>{close();msg('料件已儲存。');});};
}
function editForm(o){
 open('編輯到料追蹤','<form id="edit-form"><p class="hint">'+esc(o.name)+' · '+esc(o.machine)+'</p><div class="form-grid">'+details(o)+'</div><label class="check"><input name="received" type="checkbox" '+(o.received?'checked':'')+'> 已到料</label>'+controls('儲存變更')+'</form>');
 $('edit-form').onsubmit=e=>{e.preventDefault();const v=values(e.target);mutate({...v,type:'edit',id:o.id,version:o.version,received:v.received==='on'},()=>{close();msg('訂單已更新。');});};
}
const blank=(p)=>({key:p?.vendor||p?.internal||'',machine:p?.machine||'',qty:'1',custom:{},eta:'',mr:'',po:''});
function begin(p){draft=[blank(p)];orderForm();}
function sum(r){const p=lookup(state,r.key),n=Number(r.qty),c=p?.cents*n;return p&&/^\d{1,6}$/.test(r.qty)&&n>0&&Number.isSafeInteger(c)&&c<=1e14?c:0;}
function linePreview(i){
 const r=draft[i],p=lookup(state,r.key),fs=$('editor').querySelector('[data-row="'+i+'"]');
 fs.querySelector('.match').textContent=p?p.name+' · NT$ '+fmt(p.cents):r.key.trim()?'找不到相符料號，請先到料號庫新增。':'可輸入廠商料號或台積料號。';
 fs.querySelector('.subtotal').textContent='這筆小計：NT$ '+fmt(sum(r));
 $('batch-total').textContent='合計：NT$ '+fmt(draft.reduce((n,v)=>n+sum(v),0));
}
function orderForm(){
 open('新增訂單','<form id="order-form"><p class="hint">先輸入任一料號，就會帶出品名、單價和預設機台。交期、MR、PO 都可稍後補。</p>'+
 draft.map((r,i)=>'<fieldset data-row="'+i+'"><legend>料件 '+(i+1)+'</legend><div class="form-grid">'+input('料號','key',r.key,'list="part-list" required maxlength="120"')+
 input('機台（可改）','machine',r.machine,'list="machine-list" maxlength="120"')+
 input('數量','qty',r.qty,'type="number" min="1" max="999999" step="1" required')+'</div><p class="match"></p><details '+(r.eta||r.mr||r.po||Object.values(r.custom).some(Boolean)?'open':'')+'><summary>交期、MR、PO／自訂欄位</summary><div class="form-grid">'+details(r)+'</div></details>'+
 '<div class="item-foot"><span class="subtotal"></span>'+(draft.length>1?'<button type="button" data-remove="'+i+'">移除這列</button>':'')+'</div></fieldset>').join('')+
 '<div class="form-actions"><button type="button" id="add-row">＋ 新增一列</button><output id="batch-total"></output><button type="submit" class="primary">儲存訂單</button></div></form>');
 draft.forEach((_,i)=>linePreview(i));
 $('order-form').oninput=e=>{
  const fs=e.target.closest('[data-row]');if(!fs||!e.target.name)return;
  const i=Number(fs.dataset.row),r=draft[i],k=e.target.name;
  if(k==='key'){
   const before=lookup(state,r.key);r.key=e.target.value;const p=lookup(state,r.key);
   if(!r.machineOverride&&(p||before)){r.machine=p?.machine||'';fs.querySelector('[name="machine"]').value=r.machine;}
  }else if(k.startsWith('custom-'))r.custom[k.slice(7)]=e.target.value;
  else {r[k]=e.target.value;if(k==='machine')r.machineOverride=!!r.machine.trim();}
  linePreview(i);
 };
 $('add-row').onclick=()=>{if(draft.length>=30){fail('一次最多新增 30 列。');return;}draft.push(blank());orderForm();$('editor').querySelector('[data-row="'+(draft.length-1)+'"] input').focus();};
 $('order-form').querySelectorAll('[data-remove]').forEach(b=>b.onclick=()=>{draft.splice(Number(b.dataset.remove),1);orderForm();});
 $('order-form').onsubmit=e=>{e.preventDefault();const rows=draft.map(r=>({...r,partId:lookup(state,r.key)?.id}));if(rows.some(r=>!r.partId))return fail('有一列料號還未對應，請確認或先新增料件。');mutate({type:'create',rows},()=>{close();tab('orders');msg('已新增 '+rows.length+' 筆訂單。');});};
}
$('new-top').onclick=()=>state&&begin();
$('part-button').onclick=()=>state&&partForm();
function fieldManager(moveId){
 const rows=state.fields.map((f,i)=>'<li><span>'+esc(f.label)+'</span><div class="move-buttons"><button type="button" data-field-at="'+i+'" data-step="-1" aria-label="上移 '+esc(f.label)+'" '+(i===0?'disabled':'')+'>↑ 上移</button><button type="button" data-field-at="'+i+'" data-step="1" aria-label="下移 '+esc(f.label)+'" '+(i===state.fields.length-1?'disabled':'')+'>↓ 下移</button></div></li>').join('');
 open('自訂欄位','<p class="hint">這裡只調整自訂欄位，基本欄位維持原位。排好就會儲存，已填的內容不變。</p>'+
 (rows?'<ol class="field-order">'+rows+'</ol>':'<p class="hint">還沒有自訂欄位。</p>')+'<form id="field-form">'+input('欄位名稱','label','','required maxlength="30" placeholder="例如：請購人"')+controls('加入欄位')+'</form>');
 $('field-form').onsubmit=e=>{e.preventDefault();mutate({type:'field',label:values(e.target).label},()=>{close();msg('已加入自訂欄位。');});};
 $('dialog-body').querySelectorAll('[data-field-at]').forEach(b=>b.onclick=()=>{
  const expected=state.fields.map(f=>f.id),at=Number(b.dataset.fieldAt),to=at+Number(b.dataset.step),order=[...expected];
  if(to<0||to>=order.length)return;
  [order[at],order[to]]=[order[to],order[at]];
  mutate({type:'field-order',expected,order},()=>{fieldManager(expected[at]);msg('自訂欄位順序已儲存。');});
 });
 if(moveId){
  const idx=state.fields.findIndex(f=>f.id===moveId);
  $('dialog-body').querySelector('[data-field-at="'+idx+'"]:not(:disabled)')?.focus();
 }
}
$('field-button').onclick=()=>state&&fieldManager();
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
