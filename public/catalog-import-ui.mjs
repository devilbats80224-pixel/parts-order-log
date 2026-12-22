import {catalogDefinitions,catalogMapping,findCatalogHeader,readCatalogRows,proposeCatalogRow} from './catalog-import.mjs';
import {catalogImportMatches,catalogClasses,catalogPath,catalogMachineLabels,catalogWorkbookList,money} from './model.mjs';
export function catalogImportSheet({state,editor,open,close,fail,msg,mutate,esc}){
 let workbook,sheet=0,header=0,rows=[],mapping={},created=[],review=[],fileRun=0;
 const pick=id=>editor.querySelector('#'+id);
 const host=()=>pick('catalog-excel-content');
 const display=x=>typeof x==='string'?x:'';
 const colName=index=>{
  let name='';
  for(let i=index+1;i;i=Math.floor((i-1)/26))name=String.fromCharCode(65+(i-1)%26)+name;
  return name;
 };
 const opt=(value,text,current)=>'<option value="'+esc(value)+'"'+(String(current)===String(value)?' selected':'')+'>'+esc(text)+'</option>';
 const resetMapping=()=>{mapping=catalogMapping(state,rows[header]?.cells??[]);created=[];};
 const errorClear=()=>{editor.querySelector('#form-error').hidden=true;};
 const selectSheet=index=>{
  sheet=Number(index);rows=workbook.rows(sheet);
  if(!rows.length)throw Error('工作表沒有資料，請選另一張。');
  header=findCatalogHeader(rows,state);resetMapping();showMapping();
 };
 function showMapping(){
  errorClear();
  const cols=Math.max(...rows.map(x=>x.cells.length),0),defs=catalogDefinitions(state,created);
  const head=rows[header]?.cells??[];
  host().innerHTML='<div class="form-grid"><label>工作表<select id="catalog-excel-sheet">'+workbook.sheetNames.map((n,i)=>opt(i,n,sheet)).join('')+'</select></label>'+
   '<label>欄名所在列<select id="catalog-excel-head">'+rows.slice(0,45).map((r,i)=>opt(i,'第 '+r.line+' 列｜'+r.cells.map(display).filter(Boolean).join('、').slice(0,80),header)).join('')+'</select></label></div>'+
   '<p class="hint">不必跟料號庫欄位一樣多。可跳過、改對應，或用 Excel 欄名新增自訂欄。</p>'+
   '<div class="form-grid" id="catalog-excel-map">'+Array.from({length:cols},(_,i)=>{
    const raw=display(head[i]).trim(),createdChoice=created.find(x=>x.key==='new:'+i);
    return '<label>'+esc(colName(i)+'｜'+(raw||'未命名'))+
     '<select data-catalog-map="'+i+'">'+opt('','略過這欄',mapping[i])+defs.map(x=>opt(x.id,x.label,mapping[i])).join('')+
      (!createdChoice?opt('new:'+i,'新增自訂欄位',mapping[i]):'')+'</select>'+
      (createdChoice?'<span class="hint">新欄位名稱</span><input data-new-catalog-label="'+i+'" value="'+esc(createdChoice.label)+'" maxlength="30">':'')+'</label>';
   }).join('')+'</div>'+
   '<div class="form-actions"><button type="button" id="catalog-excel-pick-other">另選檔案</button><button type="button" class="primary" id="catalog-excel-preview">預覽要新增／更新的料件</button></div>';
  pick('catalog-excel-pick-other').onclick=()=>pick('catalog-excel-file').click();
  pick('catalog-excel-sheet').onchange=e=>{try{selectSheet(e.target.value);}catch(err){fail(err.message);}};
  pick('catalog-excel-head').onchange=e=>{header=Number(e.target.value);resetMapping();showMapping();};
  pick('catalog-excel-map').onchange=e=>{
   const col=e.target.dataset.catalogMap,newCol=e.target.dataset.newCatalogLabel;
   if(newCol!==undefined){const f=created.find(x=>x.key==='new:'+newCol);if(f)f.label=e.target.value;return;}
   if(col===undefined)return;
   const old=mapping[col],next=e.target.value;
   if(old?.startsWith('new:')&&old!==next)created=created.filter(x=>x.key!==old);
   mapping[col]=next;
   if(next==='new:'+col&&!created.some(x=>x.key===next))created.push({key:next,label:display(head[col]).trim().slice(0,30)});
   if(old?.startsWith('new:')||next.startsWith('new:'))showMapping();
  };
  pick('catalog-excel-preview').onclick=()=>{
   try{
    const normalize=x=>x.trim().normalize('NFKC').toUpperCase().replace(/\s+/g,'');
    const reserved=new Set(defs.filter(x=>!x.id.startsWith('new:')).map(x=>normalize(x.label)));
    const labels=created.map(x=>normalize(x.label));
    if(labels.some(x=>!x||reserved.has(x))||new Set(labels).size!==labels.length)throw Error('新增欄名不能空白或跟既有欄名重複。');
    review=readCatalogRows(rows,header,mapping,catalogDefinitions(state,created),cols);
    if(!review.length)throw Error('欄名下方沒有料件。');
    for(const v of review){
     if(catalogImportMatches(state,v.values).length)v.choice='';
     else if(v.values.vendor||v.values.internal)v.choice='new';
     v.included=v.choice==='new'&&!proposeCatalogRow(state,v,catalogDefinitions(state,created)).error;
    }
    showReview();
   }catch(e){fail(e.message);}
  };
 }
 function showReview(){
  errorClear();
  const defs=catalogDefinitions(state,created),selectedFields=new Set(Object.values(mapping));
  const optionLabel=x=>[x.vendor||'無廠商料號',x.internal||'無台積料號',x.name,x.machine].filter(Boolean).join('｜');
  const fieldsFor=(r,id)=>selectedFields.has(id)||Object.hasOwn(r.values,id)||['name','machine','price'].includes(id);
  const choices=r=>{
   const candidates=catalogImportMatches(state,r.values);
   return opt('','請選擇處理方式',r.choice)+opt('new','新增一筆料件',r.choice)+
    candidates.map(x=>opt(x.id,'更新 '+optionLabel(x),r.choice)).join('');
  };
  const categoryOptions=catalogClasses(state).filter(x=>x.kind!=='model').map(x=>({id:x.id,name:catalogPath(state,x.id).map(c=>c.label).join(' › ')}));
  host().innerHTML='<p class="hint">新料件至少一種料號就能建立，沒填的欄位會留白。更新時空白不會蓋掉原值。相同台積料號可有不同廠商料號；需要更新時請逐筆選對供應料件。原訂單不會跟著改。</p>'+
   '<p id="catalog-import-count" role="status"></p>'+
   review.map((r,i)=>{
    const shown=Object.entries(r.values).filter(([k])=>['name','vendor','internal'].includes(k)).map(([,v])=>v).join('｜')||'還未填料號';
    return '<fieldset class="catalog-preview-row" data-catalog-row="'+i+'"><legend>Excel 第 '+r.line+' 列｜'+esc(shown)+'</legend>'+
     '<label>新增或更新<select data-catalog-choice>'+choices(r)+'</select></label>'+
     '<p data-catalog-row-status role="status"></p>'+
     '<details><summary>查看或補填欄位／分類</summary><div class="form-grid">'+
      defs.filter(f=>fieldsFor(r,f.id)||['vendor','internal'].includes(f.id)).map(f=>
        '<label>'+esc(f.label)+(r.invalid.includes(f.id)?'（原值待補）':'')+'<input data-catalog-value="'+esc(f.id)+'" maxlength="'+(f.id==='machine'?2000:f.id==='compatibilityNote'||f.id.startsWith('new:')||!['machineModel','name','vendor','internal','price','module'].includes(f.id)?500:120)+'" value="'+esc(r.values[f.id]??'')+'"></label>').join('')+
     '</div><p class="hint">多台機台請用逗號或頓號分開；名稱可含空格。</p><label class="check"><input type="checkbox" data-catalog-create-path '+(r.addPaths?'checked':'')+'> 依 Excel 的機型、機台、部位建立缺少的分類</label>'+
     '<label class="check"><input type="checkbox" data-catalog-manual-path '+(r.classIds!==null?'checked':'')+'> 改成手動選現有分類</label><div data-catalog-path-picker hidden></div></details>'+
     '<label class="check"><input type="checkbox" data-catalog-include '+(r.included?'checked':'')+'> 匯入這列</label></fieldset>';
   }).join('')+
   '<div class="form-actions"><button type="button" id="catalog-back">返回欄位對應</button><button type="button" class="primary" id="catalog-confirm">確認匯入料號庫</button></div>';
  const count=()=>{
   const s=review.map(r=>[r,proposeCatalogRow(state,r,defs)]);
   const adds=s.filter(([r,x])=>r.included&&!x.error&&x.action==='add').length,updates=s.filter(([r,x])=>r.included&&!x.error&&x.action==='update').length;
   pick('catalog-import-count').textContent='已選：新增 '+adds+' 筆、更新 '+updates+' 筆｜待補或未對應 '+s.filter(([,x])=>x.error).length+' 筆｜未選 '+s.filter(([r])=>!r.included).length+' 筆';
  };
  const write=(el,r)=>{
   const plan=proposeCatalogRow(state,r,defs),dest=el.querySelector('[data-catalog-row-status]');
   const current=plan.candidates.find(p=>p.id===r.choice);
   const differs=current?Object.entries(plan.payload?.values??{}).flatMap(([k,v])=>{
    const f=defs.find(x=>x.id===k);if(!f)return [];
    if(k==='price')return money(v)===current.cents?[]:[f.label+'：'+(Number.isSafeInteger(current.cents)?(current.cents/100).toFixed(2):'空白')+' → '+(money(v)/100).toFixed(2)];
    if(k==='machine'){
     const old=catalogMachineLabels(state,current),existing=new Set(old.map(x=>x.trim().normalize('NFKC').toUpperCase().replace(/\s+/g,'')));
     const added=catalogWorkbookList(v).filter(x=>!existing.has(x.trim().normalize('NFKC').toUpperCase().replace(/\s+/g,'')));
     return added.length?[f.label+'新增：'+added.join('、')]:[];
    }
    const before=current.custom?.[k]??current[k]??'';
    return before===v?[]:[f.label+'：'+(before||'空白')+' → '+v];
   }):[];
   const selection=plan.payload?.classPaths?.map(x=>x.join(' › '))??plan.payload?.classIds?.map(x=>catalogPath(state,x).map(x=>x.label).join(' › '))??[];
   const value=plan.error??(plan.action==='add'?'將新增一筆。':differs.length?'將更新：'+differs.join('；')+'。':'欄位值相同，沒有要覆蓋的值。');
   dest.textContent=value+(selection.length?' 將加入分類：'+selection.join('；'):'')+
    (plan.path?.missing.length&&!selection.length?' 分類待確認：'+plan.path.missing.join('、'):'');
   dest.classList.toggle('warning',Boolean(plan.error));
  };
  host().querySelectorAll('[data-catalog-row]').forEach(el=>{
   const r=review[Number(el.dataset.catalogRow)];
   const select=el.querySelector('[data-catalog-choice]');
   const classes=el.querySelector('[data-catalog-path-picker]');
   const apply=el.querySelector('[data-catalog-include]');
   const drawCategories=()=>{
    classes.hidden=r.classIds===null;
    if(classes.hidden){classes.replaceChildren();return;}
    classes.innerHTML='<label>選機台或部位／模組（可複選）<select data-chosen-path multiple size="5">'+categoryOptions.map(x=>'<option value="'+esc(x.id)+'" '+(r.classIds.includes(x.id)?'selected':'')+'>'+esc(x.name)+'</option>').join('')+'</select></label>';
   };
   drawCategories();write(el,r);
   el.addEventListener('input',e=>{
    const t=e.target,k=t.dataset.catalogValue;
    if(k){
     r.values[k]=t.value.trim();
     if(['vendor','internal'].includes(k)){
      const candidates=catalogImportMatches(state,r.values);
      if(r.choice!=='new'&&!candidates.some(p=>p.id===r.choice)){r.choice='';r.included=false;apply.checked=false;}
      select.innerHTML=choices(r);
     }
    }else if(t===select){r.choice=t.value;r.included=Boolean(t.value)&&!proposeCatalogRow(state,r,defs).error;apply.checked=r.included;}
    else if(t===apply)r.included=t.checked;
    else if(t.hasAttribute('data-catalog-create-path'))r.addPaths=t.checked;
    else if(t.hasAttribute('data-catalog-manual-path')){r.classIds=t.checked?[]:null;drawCategories();}
    else if(t.hasAttribute('data-chosen-path'))r.classIds=Array.from(t.selectedOptions,x=>x.value);
    write(el,r);count();
   });
  });
  count();
  pick('catalog-back').onclick=showMapping;
  pick('catalog-confirm').onclick=()=>{
   const picked=review.filter(r=>r.included);
   if(!picked.length)return fail('請勾選要匯入的料件。');
   const result=picked.map(r=>proposeCatalogRow(state,r,defs));
   const bad=result.findIndex(x=>x.error);
   if(bad>=0)return fail('第 '+picked[bad].line+' 列：'+result[bad].error);
   const payload={type:'catalog-import',baseRevision:state.revision,rows:result.map(x=>x.payload),
    newFields:created.filter(f=>result.some(x=>Object.hasOwn(x.payload.values,f.key)))};
   if(new TextEncoder().encode(JSON.stringify(payload)).length>94000)return fail('這次資料量太多，請分批勾選匯入。');
   const ids=payload.rows.map(x=>x.id).filter(Boolean);
   if(new Set(ids).size!==ids.length)return fail('同一既有料件選了兩列，請只保留一列。');
   const added=result.filter(x=>x.action==='add').length;
   mutate(payload,()=>{close();msg('已匯入料號庫：新增 '+added+' 筆、更新 '+(result.length-added)+' 筆。');});
  };
 }
 open('匯入料號庫 Excel','<p class="hint">檔案只在此裝置讀取。確認後只儲存勾選的欄位和值，不上傳 Excel 檔案本身。</p>'+
  '<label>選擇 Excel 檔案<input id="catalog-excel-file" type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"></label><div id="catalog-excel-content"></div>');
 pick('catalog-excel-file').onchange=async e=>{
  const f=e.target.files?.[0], serial=++fileRun;if(!f)return;
  const content=host();content.textContent='正在讀取工作表…';errorClear();
  try{
   const {openWorkbook}=await import('./xlsx-reader.mjs');
   const loaded=await openWorkbook(f,{catalog:true});if(serial!==fileRun||!content.isConnected)return;
   workbook=loaded;selectSheet(0);
  }catch(err){if(serial===fileRun&&content.isConnected){content.replaceChildren();fail(err.message);}}
 };
}
