import assert from 'node:assert/strict';
import {chromium,webkit} from 'playwright';
import {app} from '../server.mjs';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
const server=app(':memory:');
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;
const state=async mutation=>{
 const r=await fetch(origin+'/api/state',mutation?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(mutation)}:{});
 assert.ok(r.ok, 'catalog fixture operation must succeed, status '+r.status);
 return r.json();
};
const change=async patch=>state({...patch,baseRevision:(await state()).revision});
const add=async(kind,label,parentId='')=>(await change({type:'catalog-class',op:'create',kind,label,parentId})).catalogClasses.at(-1);
let browser;
try{
 const model=await add('model','Fixture A'), other=await add('model','Fixture B');
 const one=await add('machine','FIX1',model.id),two=await add('machine','FIX2',model.id);
 const twin=await add('machine','FIX2',other.id), amb1=await add('machine','AMB3',model.id),amb2=await add('machine','AMB3',other.id);
 const remove=await add('module','Remove module',one.id), keep=await add('module','Keep module',two.id), keepOther=await add('module','Other model module',twin.id);
 await change({type:'edit-catalog-row',id:'sample-a',patch:{machine:'FIX2'}});
 await change({type:'catalog-links',id:'sample-a',mode:'add',classIds:[remove.id,keep.id,keepOther.id],compatibilityNote:'未更動備註'});
 await change({type:'catalog-links',id:'sample-b',mode:'add',classIds:[keepOther.id]});
 await change({type:'create',rows:[{partId:'sample-a',qty:1}]});
 const initial=await state();
 const open=async p=>{await p.goto(origin);await p.getByRole('button',{name:'料號庫',exact:true}).click();};
 const row=p=>p.locator('#parts [data-part-id="sample-a"]');
 const edit=p=>row(p).getByRole('button',{name:'編輯 機台',exact:true});
 const form=p=>row(p).locator('.machine-cell-form');
 const input=p=>form(p).getByRole('textbox',{name:'機台清單',exact:true});
 const defaults=p=>form(p).getByRole('combobox',{name:'下單預設機台',exact:true});
 const save=p=>form(p).getByRole('button',{name:'儲存',exact:true});
 const success=p=>p.getByText('儲存了「機台」。',{exact:true}).waitFor();
 browser=await webkit.launch();
 const touch=await browser.newPage({viewport:{width:375,height:812},isMobile:true,hasTouch:true});
 touch.setDefaultTimeout(8000);
 const oldAssets=process.env.PARTS_VERIFY_OLD_CATALOG_ASSETS;
 if(oldAssets){
  // This deliberate red demonstration uses the byte-pinned published #17
  // app and data model, not a stub and not production records.
  const assets={'app.mjs':'e11f57795f757bb2b6ce9d9fc209ea2e50c9eca015a1f10b3a74d496109ebe22',
   'model.mjs':'5393206455b8c4fe35a3f12b96930db1ee865593ae50058a47e400093d843886'};
  for(const [file,pin] of Object.entries(assets)){
   const body=await readFile(join(oldAssets,file));
   assert.equal(createHash('sha256').update(body).digest('hex'),pin);
   await touch.route('**/'+file,route=>route.fulfill({body,contentType:'text/javascript'}));
  }
 }
 await open(touch);
 assert.equal(await edit(touch).textContent(),'FIX1、FIX2');
 if(oldAssets){
  await edit(touch).tap();
  assert.equal(await row(touch).locator('input[name="value"]').inputValue(),'FIX2');
  assert.equal(await input(touch).count(),0);
  console.log('Exact published #17 red: cell displayed FIX1、FIX2; editor exposed only FIX2.');
 }else{
 await edit(touch).tap();
 assert.equal(await input(touch).inputValue(),'FIX1、FIX2','iPhone editor must show the entire displayed list, never only default FIX2');
 await input(touch).fill('FIX2 NEW4、NEW5,NEW6\nNEW6 AMB3');
 await form(touch).getByRole('checkbox',{name:'Fixture A › FIX2（保留原有機台／模組關聯）',exact:true}).uncheck();
 await save(touch).tap();
 await form(touch).getByRole('alert').getByText('請選擇「AMB3」的機型，或只記在本筆。',{exact:true}).waitFor();
 assert.deepEqual((await state()).parts,initial.parts,'ambiguous submit must not alter the ledger');
 await form(touch).getByRole('checkbox',{name:'Fixture B › AMB3',exact:true}).check();
 await form(touch).getByRole('combobox',{name:'NEW4 放入機型',exact:true}).selectOption(model.id);
 assert.equal(await defaults(touch).inputValue(),'FIX2','previous default survives reordering and edits');
 await save(touch).tap();await success(touch);
 const edited=await state(), revised=edited.parts.find(p=>p.id==='sample-a');
 const created=edited.catalogClasses.find(x=>x.label==='NEW4');
 assert.ok(created&&created.parentId===model.id);
 assert.deepEqual(revised.classIds,[keepOther.id,created.id,amb2.id]);
 assert.deepEqual(edited.catalogClasses.filter(x=>x.id!==created.id),initial.catalogClasses);
 assert.deepEqual(edited.parts.filter(p=>p.id!=='sample-a'),initial.parts.filter(p=>p.id!=='sample-a'));
 assert.deepEqual(edited.orders,initial.orders);
 assert.equal(revised.compatibilityNote,'未更動備註');
 await edit(touch).tap();
 const reopened=await input(touch).inputValue();
 assert.deepEqual(new Set(reopened.split('、')),new Set(['FIX2','NEW4','NEW5','NEW6','AMB3']));
 assert.equal(await defaults(touch).inputValue(),'FIX2');
 await form(touch).getByRole('button',{name:'取消',exact:true}).tap();
 await touch.locator('#part-search').fill('NEW5');
 await row(touch).waitFor();
 await browser.close(); browser=null;
 browser=await chromium.launch();
 const desktop=await browser.newPage({viewport:{width:1160,height:820}});
 desktop.setDefaultTimeout(8000);
 await open(desktop);
 await row(desktop).getByRole('button',{name:'編輯 機型',exact:true}).click();
 await row(desktop).getByText(/分類顯示：Fixture B／Fixture A/).waitFor();
 await row(desktop).getByRole('button',{name:'編輯分類關聯',exact:true}).click();
 await desktop.getByRole('heading',{name:'適用機台／模組',exact:true}).waitFor();
 await desktop.locator('#close-dialog').click();
 await edit(desktop).click();
 await input(desktop).fill('ONLY-1、ONLY-2');
 assert.equal(await defaults(desktop).inputValue(),'','a removed default cannot silently be assigned when several names remain');
 await defaults(desktop).selectOption('ONLY-2');
 await save(desktop).click();await success(desktop);
 await edit(desktop).click();
 assert.equal(await input(desktop).inputValue(),'ONLY-1、ONLY-2');
 assert.equal(await defaults(desktop).inputValue(),'ONLY-2');
 await input(desktop).fill('');
 await save(desktop).click();
 await form(desktop).getByRole('alert').getByText('請先確認清空，本筆料件不會刪掉。',{exact:true}).waitFor();
 await form(desktop).getByRole('checkbox',{name:'確認清空本筆機台、關聯與預設值',exact:true}).check();
 await save(desktop).click();
 await form(desktop).waitFor({state:'detached'});
 await edit(desktop).getByText('—',{exact:true}).waitFor();
 const last=await state(), cleared=last.parts.find(p=>p.id==='sample-a');
 assert.deepEqual(cleared.classIds,[]);assert.equal(cleared.machine,'');
 assert.deepEqual(last.catalogClasses,edited.catalogClasses);
 assert.deepEqual(last.orders,initial.orders);
 assert.equal(cleared.name,revised.name);assert.equal(cleared.cents,revised.cents);
 console.log('Catalog machine inline: iPhone-style WebKit and desktop Chromium verified list parity, model choices, modules/defaults, scoped search and deliberate clearing.');
 }
}catch(e){console.error('Catalog machine inline failed: '+e.message);process.exitCode=1;}
finally{await browser?.close();await new Promise(r=>server.close(r));}
