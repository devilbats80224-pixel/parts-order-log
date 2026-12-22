import {layout,customFields,catalogClasses,catalogPath,catalogImportMatches,catalogWorkbookList,money} from './model.mjs';
export const MAX_CATALOG_ROWS=150;
export const CATALOG_KEYS=['machineModel','machine','module','name','vendor','internal','price','compatibilityNote'];
export const CATALOG_ALIASES={
 machineModel:['機型','設備型號','機種','型號','Model','Machine Model'],
 machine:['機台','機台名稱','設備編號','Tool','Tool ID','Machine','Machine ID','設備機台'],
 module:['模組','部位','部位／模組','Module','Chamber'],
 name:['品名','耗材名稱','料件名稱','物料名稱','名稱','Part Name','Description','Name'],
 vendor:['廠商料號','供應商料號','製造商料號','Vendor Part Number','MPN','Supplier PN','P/N'],
 internal:['台積料號','內部料號','台積電料號','TSMC Part Number','Internal PN','Material Number','物料編號'],
 price:['單價','採購單價','價格','Unit Price','Price','單價 (NT$)','單價（NT$）'],
 compatibilityNote:['共用備註','適用備註','備註','Notes','Compatibility Note']
};
const key=x=>String(x??'').trim().normalize('NFKC').toUpperCase().replace(/\s+/gu,'');
const dest=id=>id==='unitCents'?'price':id;
const val=x=>typeof x==='string'?x.trim():'';
export function catalogMapping(state,head){
 const labels=new Map();
 const add=(id,label)=>{const k=key(label);if(!k)return;if(!labels.has(k))labels.set(k,new Set());labels.get(k).add(id);};
 for(const [id,aliases] of Object.entries(CATALOG_ALIASES))for(const a of aliases)add(id,a);
 for(const c of layout(state,'parts'))add(dest(c.id),c.label);
 const unique=new Map();
 for(const [i,label] of head.entries()){
  const ids=labels.get(key(val(label)));if(ids?.size!==1)continue;
  const [id]=ids;if(!unique.has(id))unique.set(id,[]);unique.get(id).push(i);
 }
 return Object.fromEntries(Array.from(unique).filter(([,cols])=>cols.length===1).map(([id,[index]])=>[index,id]));
}
export function findCatalogHeader(rows,state){
 let best=0,score=-1;
 rows.slice(0,25).forEach((r,i)=>{
  const fields=Object.values(catalogMapping(state,r.cells));
  if(!fields.includes('vendor')&&!fields.includes('internal'))return;
  if(fields.length>score){best=i;score=fields.length;}
 });
 return best;
}
export function readCatalogRows(rows,header,mapping,defs,columns){
 const valid=new Set(defs.map(x=>x.id));
 const mapped=Object.entries(mapping).filter(([,id])=>id);
 if(new Set(mapped.map(([,id])=>id)).size!==mapped.length||mapped.some(([col,id])=>!/^\d+$/.test(col)||Number(col)>=columns||!valid.has(id)))
  throw Error('每個欄位只可對應一個 Excel 欄。');
 if(!mapped.some(([,id])=>['vendor','internal'].includes(id)))throw Error('請至少對應廠商料號或台積料號。');
 const selected=rows.slice(header+1).filter(r=>r.cells.some(x=>x!==''&&x!=null));
 if(selected.length>MAX_CATALOG_ROWS)throw Error('一次最多預覽 150 筆。請先把工作表拆成較小的檔案。');
 return selected.map(({line,cells})=>{
  const values={},invalid=[];
  for(const [col,id] of mapped){
   const cell=cells[Number(col)];
   if(typeof cell==='string'){if(cell.trim())values[id]=cell.trim();}
   else if(id==='price'&&typeof cell?.number==='string')values[id]=cell.number;
   else if(cell!=null){invalid.push(id);}
  }
  return {line,values,invalid,choice:'',included:false,classIds:null,addPaths:false};
 });
}
export function catalogPaths(state,v){
 if(!v.machineModel&&!v.module)return {paths:[],missing:[]};
 if(!v.machineModel&&v.module)return {paths:[],missing:['請填機型，或手動選擇部位／模組。']};
 const models=v.machineModel?[v.machineModel.trim()]:[],machines=catalogWorkbookList(v.machine??''),
  modules=catalogWorkbookList(v.module??'');
 if(models.length!==1||!machines.length)return {paths:[],missing:v.module?['請用一個機型與一台機台對應模組，或手動選分類。']:[]};
 if(modules.length&&machines.length!==1)return {paths:[],missing:['有多台機台，請手動選模組，避免套到錯的機台。']};
 const source=machines.flatMap(m=>modules.length?modules.map(x=>[models[0],m,x]):[[models[0],m]]);
 const paths=[],missing=[];
 for(const words of source){
  const matches=catalogClasses(state).filter(c=>c.kind===(words.length===3?'module':'machine')&&
   catalogPath(state,c.id).map(n=>key(n.label)).join('\u0001')===words.map(key).join('\u0001'));
  if(matches.length===1)paths.push(matches[0].id);else missing.push(words.join(' › '));
 }
 return {paths,missing,source};
}
export function proposeCatalogRow(s,r,defs){
 const candidates=catalogImportMatches(s,r.values), v=r.values;
 const current=candidates.find(x=>x.id===r.choice);
 const action=r.choice==='new'?'add':current?'update':'pending';
 const applicable=Object.fromEntries(Object.entries(v).filter(([k,x])=>k!=='module'&&typeof x==='string'&&x.trim()));
 let path;
 try{path=catalogPaths(s,v);catalogWorkbookList(v.machine??'');}
 catch(e){return {action,error:e.message,candidates,path:{paths:[],missing:[]}};}
 if(r.invalid.some(k=>!v[k]))return {action,error:'工作表有公式或不明格式；請填可讀的值。',candidates,path};
 if(!v.vendor&&!v.internal)return {action,error:'至少需要一種料號。',candidates,path};
 if(action==='pending')return {action,error:candidates.length?'請明確選要更新的料件，或確認新增。':'請選擇新增料件。',candidates,path};
 if(action==='add'&&!v.name)return {action,error:'新增時請填品名。',candidates,path};
 if(action==='add'&&!v.machine)return {action,error:'新增時請填至少一台機台。',candidates,path};
 if(action==='add'&&!v.price)return {action,error:'新增時請填單價；未知不要填成 0。',candidates,path};
 try{if(v.price)money(v.price);}catch(e){return {action,error:e.message,candidates,path};}
 if(action==='add'&&candidates.length&&!v.vendor)return {action,error:'台積料號已有供應料件。要新增不同供應商，請填廠商料號；不會把現有供應料件合併。',candidates,path};
 if(v.vendor&&action==='add'&&candidates.some(p=>p.vendor&&key(p.vendor)===key(v.vendor)))
  return {action,error:'這個廠商料號已存在，請選擇更新原料件。',candidates,path};
 if(r.classIds===null&&v.module&&path.missing.length&&!(r.addPaths&&path.source?.length))
  return {action,error:'模組未對應，請手動選分類，或建立此列完整分類。',candidates,path};
 if(r.classIds!==null&&v.module&&!r.classIds.length)return {action,error:'有模組資料時請選擇分類，或清空此列模組欄再繼續。',candidates,path};
 const allowed=new Set(defs.map(x=>x.id));
 if(Object.keys(applicable).some(k=>!allowed.has(k)))return {action,error:'欄位對應已變更，請回上一步。',candidates,path};
 return {action,candidates,path,payload:{line:r.line,...(current?{id:current.id}:{}),values:applicable,
   ...(r.classIds!==null?{classIds:r.classIds}:path.source?.length&&r.addPaths?{classPaths:path.source}:path.paths.length?{classIds:path.paths}:{})}};
}
export const catalogDefinitions=(state,created)=>[
 ...CATALOG_KEYS.map(id=>({id,label:layout(state,'parts').find(c=>dest(c.id)===id)?.label??CATALOG_ALIASES[id][0]})),
 ...customFields(state,'parts').map(f=>({id:f.id,label:layout(state,'parts').find(c=>c.id===f.id)?.label??f.label})),
 ...created.map(f=>({id:f.key,label:f.label}))
];
