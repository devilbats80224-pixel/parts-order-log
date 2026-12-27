// Actual clean first-use UI, no production connection, no fabricated IDs/prices/orders.
import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {app} from '../server.mjs';
import {fresh} from '../public/model.mjs';
import {DatabaseSync} from 'node:sqlite';
import {mkdir,readdir,writeFile,readFile,unlink} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
const out=process.env.PARTS_PUBLIC_TEMPLATE_DIR;assert.ok(out);await mkdir(out,{recursive:true});assert.deepEqual(await readdir(out),[]);
const H=b=>createHash('sha256').update(b).digest('hex'),captures=[],checks=[];
const source={index:H(await readFile('public/index.html')),app:H(await readFile('public/app.mjs')),model:H(await readFile('public/model.mjs')),css:H(await readFile('public/style.css'))};
for(const [mode,engine] of [['desktop',chromium],['mobile',webkit]]){
 const mobile=mode==='mobile',dbPath=join(out,'isolated-'+mode+'.sqlite');const seed=new DatabaseSync(dbPath);seed.exec('CREATE TABLE ledger (id INTEGER PRIMARY KEY CHECK(id=1),state TEXT NOT NULL)');const clean={...fresh(),parts:[]};assert.equal(clean.orders.length,0);
 seed.prepare('INSERT INTO ledger VALUES(1,?)').run(JSON.stringify(clean));seed.close();
 const server=app(dbPath);await new Promise(ok=>server.listen(0,'127.0.0.1',ok));const origin='http://127.0.0.1:'+server.address().port;
 let browser,context;let outward=0,writes=0;const errors=[];
 try{
  browser=await engine.launch();context=await browser.newContext({...mobile?devices['iPhone 13']:{viewport:{width:1280,height:840},deviceScaleFactor:1},serviceWorkers:'block'});
  const p=await context.newPage();p.on('pageerror',e=>errors.push(e.name));
  await context.route(/^https?:/u,r=>{const q=r.request();if(!q.url().startsWith(origin+'/')){outward++;return r.abort();}if(q.method()!=='GET'){writes++;return r.abort();}return r.continue();});
  await p.goto(origin);
  const wanted=new Set(['01-code','catalog-import','04-export','08-column','09-class','column-handle',...mobile?['02-new','02-order']:[]]);
  async function shot(name,target){
   if(!wanted.has(name))return;
   await target.waitFor({state:'visible'});await target.scrollIntoViewIfNeeded();
   if(mobile&&name==='02-new')await p.evaluate(()=>window.scrollTo(0,0));
   if(mobile&&['02-order','08-column'].includes(name))await target.evaluate(e=>e.scrollIntoView({block:'center',inline:'center'}));
   if(mobile&&name==='08-column')await p.waitForTimeout(150);const r=await target.evaluate(e=>{
    const b=e.getBoundingClientRect(),x=b.x+b.width/2,y=b.y+b.height/2,hit=document.elementFromPoint(x,y);
    if(b.x<0||b.y<3||b.right>innerWidth+1||b.bottom>innerHeight-3||!(hit===e||e.contains(hit)))return null;
    const marker=document.createElement('div');marker.id='public-guide-frame';const d=document.querySelector('dialog[open]');Object.assign(marker.style,{position:'fixed',left:Math.max(0,b.x-2)+'px',top:Math.max(0,b.y-2)+'px',width:(b.width+4)+'px',height:(b.height+4)+'px',boxSizing:'border-box',border:'3px solid #c92026',borderRadius:'6px',zIndex:'2147483647',pointerEvents:'none'});(d||document.body).append(marker);
    return {x:b.x,y:b.y,width:b.width,height:b.height};
   });assert.ok(r,'actual control not visible '+name+' '+mode);
   const file=name+'-'+mode+'.png',png=await p.screenshot({scale:'css',animations:'disabled'});await p.evaluate(()=>document.getElementById('public-guide-frame').remove());assert.ok(png.length>9000);
   await writeFile(join(out,file),png,{flag:'wx'});captures.push({name:file,sha256:H(png),bytes:png.length,dimensions:[png.readUInt32BE(16),png.readUInt32BE(20)],mode,controls:[r]});
  }
  const before=await p.evaluate(()=>fetch('/api/state').then(r=>r.json()));assert.equal(before.parts.length,0);assert.equal(before.orders.length,0);
  await p.getByRole('button',{name:'料號庫',exact:true}).click();await shot('01-library',p.locator('#part-search'));await shot('01-add',p.locator('#part-button'));await p.locator('#part-button').click();
  const form=p.locator('#part-form');await form.waitFor({state:'visible'});await form.locator('input[name="name"]').fill('Shield');assert.equal(await form.locator('input[name="vendor"]').inputValue(),'');assert.equal(await form.locator('input[name="internal"]').inputValue(),'');assert.equal(await form.locator('input[name="price"]').inputValue(),'');
  await shot('01-input',form.locator('input[name="name"]'));await shot('01-code',form.locator('input[name="internal"]'));await form.locator('[data-draft-cancel]').click();
  await shot('column-handle',p.getByRole('button',{name:'拖曳 機型',exact:true}));
  await p.locator('#catalog-import-button').click();await shot('catalog-import',p.locator('#catalog-excel-file'));await p.locator('#close-dialog').click();
  await p.getByRole('button',{name:'＋ 新增分類',exact:true}).click();await shot('09-class',p.getByLabel('分類名稱',{exact:true}));await p.locator('#close-dialog').click();
  await p.getByRole('button',{name:'訂單追蹤',exact:true}).click();await shot('02-new',p.locator('#new-top'));await p.locator('#new-top').click();
  const draft=p.locator('[data-row="0"]');await draft.waitFor({state:'visible'});assert.equal(await draft.getByLabel('料號',{exact:true}).inputValue(),'');await shot('02-order',draft.getByLabel('料號',{exact:true}));await shot('02-save',p.getByRole('button',{name:'儲存訂單',exact:true}));
  await p.getByRole('button',{name:'取消新增',exact:true}).click();
  await shot('03-track',p.getByLabel('搜尋訂單'));await p.getByRole('button',{name:'匯入領料單 Excel'}).click();
  const material=p.locator('#editor[open] #material-file');await material.waitFor({state:'visible'});await shot('04-import',material);await p.locator('#close-dialog').click();
  await p.getByRole('button',{name:'匯出訂單 Excel',exact:true}).click();await shot('04-export',p.locator('#order-export-download'));await p.locator('#close-dialog').click();
  await p.locator('#orders-pane').getByRole('button',{name:'＋ 新增欄位',exact:true}).click();await shot('08-column',p.getByLabel('新欄位名稱',{exact:true}));await p.locator('#orders-controls [data-grid-close]').click();
  const after=await p.evaluate(()=>fetch('/api/state').then(r=>r.json()));assert.deepEqual(after,before);assert.equal(outward,0);assert.equal(writes,0);assert.deepEqual(errors,[]);
  checks.push({mode,sourcePartName:'Shield',actualBlankPartNumber:true,actualBlankPrice:true,actualNoOrder:true,outward,writes});
 }finally{await context?.close();await browser?.close();await new Promise(ok=>server.close(ok));await unlink(dbPath);}
}
assert.equal(captures.length,14);await writeFile(join(out,'capture.json'),JSON.stringify({schema:'parts-actual-first-use-public-nomenclature-v1',commit:process.env.GITHUB_SHA,source,ownerSuppliedPartName:'Shield',noInventedPartNumberPriceOrOrder:true,checks,captures},null,2)+'\n',{flag:'wx'});
