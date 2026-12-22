import {chooseHeader,previewRows,propose,MAX_IMPORT_ROWS} from './material-import.mjs';
import {layout,orderReference,numberedOrderBatches,orderNumberLabel,formatOpenedAt} from './model.mjs';

export function materialSheet({state,open,close,fail,msg,mutate,editor,esc,batchId:initialBatchId=''}){
 let workbook, activeFile=0;
 let rows=[], mapping={}, header=0, review=[], sheet=0;
 const groups=numberedOrderBatches(state).reverse();
 let batchId=initialBatchId;
 const batchName=g=>orderNumberLabel(g.number)+'｜'+formatOpenedAt(g.openedAt)+'｜'+g.rows.length+' 筆'+(g.note?'｜'+g.note.slice(0,48):'');
 const host=()=>editor.querySelector('#material-content');
 const cols=layout(state), labels=new Map(cols.map(c=>[c.id,c.label]));
 const customIds=new Set(state.fields.map(x=>x.id));
 const fields=state.fields.map(f=>({...f,alias:labels.get(f.id)}));
 const defs=[['part','比對用料號（'+labels.get('vendor')+'／'+labels.get('internal')+'）'],['name',labels.get('name')+'（只顯示，不改訂單）'],
  ...cols.filter(c=>['mr','po','eta'].includes(c.id)||customIds.has(c.id)).map(c=>[customIds.has(c.id)?'custom:'+c.id:c.id,c.label])];
 const display=(x)=>typeof x==='string'?x:'';
 const colName=(i)=>i<26?String.fromCharCode(65+i):String.fromCharCode(64+Math.floor(i/26))+String.fromCharCode(65+i%26);
 const opt=(k,v,on)=>'<option value="'+esc(k)+'" '+(on?'selected':'')+'>'+esc(v)+'</option>';
 const picker=(label,id,options)=>'<label>'+label+'<select id="'+id+'">'+options+'</select></label>';
 const mappingPanel=()=>{
  const length=Math.max(...rows.map(r=>r.cells.length),0);
  const head=rows[header]?.cells??[];
  const cols=Array.from({length},(_,i)=>[i,colName(i)+'｜'+(display(head[i]).trim().slice(0,80)||'未命名')]);
  const sources=workbook.sheetNames;
  const sheetSelect=sources.length>1?picker('工作表','material-sheet',sources.map((v,i)=>opt(i,v,i===sheet)).join('')):'';
  const headings=rows.slice(0,25).map((r,i)=>opt(i,'第 '+r.line+' 列｜'+r.cells.map(display).filter(Boolean).join('、').slice(0,90),i===header)).join('');
  const fields=defs.map(([f,n])=>'<label>'+esc(n)+'<select data-map="'+esc(f)+'">'+opt('','不帶入',mapping[f]===undefined)+cols.map(([i,v])=>opt(i,v,mapping[f]===i)).join('')+'</select></label>').join('');
  const batches=opt('','不限訂單（逐列核對）',!batchId)+groups.map(g=>opt(g.id,batchName(g),g.id===batchId)).join('');
  host().innerHTML=picker('只帶入哪張訂單','material-batch',batches)+sheetSelect+picker('標題在哪一列','material-heading',headings)+'<div class="form-grid material-grid">'+fields+'</div><p class="hint">選好從 Excel 哪一欄帶入。交期請用 YYYY-MM-DD；有前導 0 的單號或料號建議在 Excel 設為文字。</p><button type="button" class="primary" id="material-review">預覽帶入內容</button>';
  editor.querySelector('#material-batch').onchange=e=>{batchId=e.target.value;review=[];};
  editor.querySelector('#material-sheet')?.addEventListener('change',e=>showSheet(Number(e.target.value)));
  editor.querySelector('#material-heading').onchange=e=>{header=Number(e.target.value);mapping={};mappingPanel();};
  host().querySelectorAll('[data-map]').forEach(el=>el.onchange=e=>{
   const f=e.target.dataset.map,v=e.target.value;
   if(v==='')delete mapping[f];else mapping[f]=Number(v);
  });
  editor.querySelector('#material-review').onclick=()=>{
   if(mapping.part===undefined||!Object.keys(mapping).some(k=>k!=='part'&&k!=='name'))return fail('請選比對用料號，以及至少一個要帶入的欄位。');
   const source=Object.values(mapping);
   if(new Set(source).size!==source.length)return fail('同一個 Excel 欄位只對應一次，請調整欄位配對。');
   const relevant=rows.slice(header+1).filter(r=>source.some(col=>r.cells[col]!==undefined&&r.cells[col]!==''));
   if(!relevant.length)return fail('標題下方找不到可以帶入的資料。');
   if(relevant.length>MAX_IMPORT_ROWS)return fail('每次最多匯入 150 筆，請拆檔。');
   review=previewRows(relevant,mapping,state.orders,batchId).map(r=>({...r,selected:!!r.orderId&&!propose(r,r.orderId).error}));
   const e=editor.querySelector('#form-error');if(e)e.hidden=true;
   reviewPanel();
  };
 };
 const orderName=(o)=>[o.machine,o.name,o.vendor&&'廠商料號 '+o.vendor,o.internal&&'台積料號 '+o.internal,formatOpenedAt(o.createdAt),o.qty+' 件',o.mr&&'MR '+o.mr,o.po&&'PO '+o.po,orderReference(o)].filter(Boolean).join('｜');
 const reviewPanel=()=>{
  host().innerHTML=(batchId?'<p data-material-scope>只帶入：'+esc(batchName(groups.find(g=>g.id===batchId)))+'</p>':'')+'<p class="hint">可改預覽內容或取消勾選。找不到料號不會新增訂單，同料號有多筆請自己選；原本已有不同內容也不會被蓋掉。</p>'+
   review.map((r,i)=>{
    const labels=defs.filter(([f])=>Object.hasOwn(r.values,f)).map(([f,n])=>'<label>'+esc(n)+'<input data-material-value="'+esc(f)+'" value="'+esc(r.values[f])+'" maxlength="'+(f.startsWith('custom:')?500:120)+'"'+(f==='eta'?' placeholder="YYYY-MM-DD"':'')+'></label>').join('');
    return '<fieldset data-material-row="'+i+'"><legend>Excel 第 '+r.line+' 列</legend><p>'+esc(r.part||'沒有可用料號')+(r.name?'｜'+esc(r.name):'')+'</p>'+
     (r.ignored?'<p class="hint">公式或無法安全辨識的格式已略過，可在此手動補值。</p>':'')+
     (r.candidates.length>1?'<label>請選對應訂單<select data-material-order>'+opt('','暫不帶入',!r.orderId)+r.candidates.map(o=>opt(o.id,orderName(o),r.orderId===o.id)).join('')+'</select></label>':
      r.candidates.length===1?'<p class="hint">'+esc(orderName(r.candidates[0]))+'</p>':'<p class="hint">'+(r.many?'這個料號符合超過 100 筆訂單，請直接到訂單列表編輯。':(batchId?'這一批沒有相符料號。':'找不到料號相符的訂單。'))+'</p>')+
     (r.candidates.length?'<div class="form-grid">'+labels+'</div>':'')+
     '<label class="check"><input type="checkbox" data-material-include '+(r.selected?'checked':'')+' '+(!r.candidates.length?'disabled':'')+'> 帶入第 '+r.line+' 列</label><p class="hint" data-material-status></p></fieldset>';
   }).join('')+
   '<div class="form-actions"><button type="button" id="material-back">返回欄位對應</button><button type="button" class="primary" id="material-apply">確認帶入</button></div>';
  const update=(el)=>{
   const r=review[Number(el.dataset.materialRow)], p=propose(r,r.orderId);
   const status=el.querySelector('[data-material-status]');
   status.textContent=p.error??'可帶入，原訂單其餘資訊不變。';
  };
  host().querySelectorAll('[data-material-row]').forEach(el=>{
   update(el);
   el.oninput=e=>{
    const r=review[Number(el.dataset.materialRow)], t=e.target;
    if(t.matches('[data-material-value]'))r.values[t.dataset.materialValue]=t.value;
    if(t.matches('[data-material-order]')){r.orderId=t.value;r.selected=!!r.orderId&&!propose(r,r.orderId).error;el.querySelector('[data-material-include]').checked=r.selected;}
    if(t.matches('[data-material-include]'))r.selected=t.checked;
    update(el);
   };
  });
  editor.querySelector('#material-back').onclick=mappingPanel;
  editor.querySelector('#material-apply').onclick=()=>{
   const chosen=review.filter(r=>r.selected);
   if(!chosen.length)return fail('沒有勾選要帶入的資料。');
   const updates=chosen.map(r=>propose(r,r.orderId));
   const invalid=updates.findIndex(x=>x.error);
   if(invalid>=0)return fail('第 '+chosen[invalid].line+' 列：'+updates[invalid].error);
   if(new Set(updates.map(r=>r.id)).size!==updates.length)return fail('有兩列對到同一筆訂單，請保留其中一列。');
   mutate({type:'material-import',rows:updates,...(batchId?{batchId}:{})},()=>{close();msg('已帶入 '+updates.length+' 筆訂單。');});
  };
 };
 const showSheet=(index)=>{
  try{
   const next=workbook.rows(index);
   if(!next.length)throw Error('這個工作表沒有資料。');
   const e=editor.querySelector('#form-error');if(e)e.hidden=true;
   rows=next;sheet=index;
   const found=chooseHeader(rows,fields);header=found.row;mapping=found.mapping;mappingPanel();
  }catch(e){fail(e.message);}
 };
 open('匯入領料單 Excel','<label>選擇 Excel 檔案<input id="material-file" type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"></label><p class="hint">Excel 只在這個瀏覽器讀取，不會上傳原檔。確認後只儲存你選的欄位。</p><div id="material-content"></div>');
 const input=editor.querySelector('#material-file');
 input.onchange=async()=>{
  const token=++activeFile, file=input.files[0];
  host().replaceChildren(); workbook=null;
  const err=editor.querySelector('#form-error');if(err)err.hidden=true;
  if(!file)return;
  try{
   const {openWorkbook}=await import('./xlsx-reader.mjs');
   const loaded=await openWorkbook(file);
   if(token!==activeFile||!input.isConnected||!editor.open)return;
   workbook=loaded;showSheet(0);
  }catch(e){if(token===activeFile&&input.isConnected&&editor.open)fail(e.message||'無法讀取這份 Excel。');}
 };
}
