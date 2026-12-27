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
const correctionOnly=process.env.PARTS_MOBILE_CORRECTION==='1';
for(const [mode,engine] of correctionOnly?[['mobile',webkit]]:[['desktop',chromium],['mobile',webkit]]){
 const mobile=mode==='mobile',dbPath=join(out,'isolated-'+mode+'.sqlite');const seed=new DatabaseSync(dbPath);seed.exec('CREATE TABLE ledger (id INTEGER PRIMARY KEY CHECK(id=1),state TEXT NOT NULL)');const clean={...fresh(),parts:[]};assert.equal(clean.orders.length,0);
 seed.prepare('INSERT INTO ledger VALUES(1,?)').run(JSON.stringify(clean));seed.close();
 const server=app(dbPath);await new Promise(ok=>server.listen(0,'127.0.0.1',ok));const origin='http://127.0.0.1:'+server.address().port;
 let browser,context;let outward=0,writes=0;const errors=[];
 try{
  browser=await engine.launch();context=await browser.newContext({...mobile?devices['iPhone 13']:{viewport:{width:1280,height:840},deviceScaleFactor:1},serviceWorkers:'block'});
  const p=await context.newPage();p.on('pageerror',e=>errors.push(e.name));
  await context.route(/^https?:/u,r=>{const q=r.request();if(!q.url().startsWith(origin+'/')){outward++;return r.abort();}if(q.method()!=='GET'){writes++;return r.abort();}return r.continue();});
  await p.goto(origin);
  async function shot(name,target){
   if(correctionOnly&&!['02-order','08-column'].includes(name))return;
   await target.waitFor({state:'visible'});await target.scrollIntoViewIfNeeded();if(correctionOnly)await target.evaluate(e=>e.scrollIntoView({block:'center',inline:'nearest'}));const r=await target.evaluate(e=>{
    const b=e.getBoundingClientRect(),x=b.x+b.width/2,y=b.y+b.height/2,hit=document.elementFromPoint(x,y);
    if(b.x<2||b.y<2||b.right>innerWidth-2||b.bottom>innerHeight-2||!(hit===e||e.contains(hit)))return null;
    const marker=document.createElement('div');marker.id='public-guide-frame';const d=document.querySelector('dialog[open]');Object.assign(marker.style,{position:'fixed',left:Math.max(0,b.x-2)+'px',top:Math.max(0,b.y-2)+'px',width:(b.width+4)+'px',height:(b.height+4)+'px',boxSizing:'border-box',border:'3px solid #c92026',borderRadius:'6px',zIndex:'2147483647',pointerEvents:'none'});(d||document.body).append(marker);
    return {x:b.x,y:b.y,width:b.width,height:b.height};
   });assert.ok(r,'actual control not visible '+name+' '+mode);
   const file=name+'-'+mode+'.png',png=await p.screenshot({scale:'css',animations:'disabled'});await p.evaluate(()=>document.getElementById('public-guide-frame').remove());assert.ok(png.length>9000);
   await writeFile(join(out,file),png,{flag:'wx'});captures.push({name:file,sha256:H(png),bytes:png.length,dimensions:[png.readUInt32BE(16),png.readUInt32BE(20)],mode,controls:[r]});
  }
  const before=await p.evaluate(()=>fetch('/api/state').then(r=>r.json()));assert.equal(before.parts.length,0);assert.equal(before.orders.length,0);
  await p.getByRole('button',{name:'訂單追蹤',exact:true}).click();await shot('02-new',p.locator('#new-top'));await p.locator('#new-top').click();
  const draft=p.locator('[data-row="0"]');await draft.waitFor({state:'visible'});assert.equal(await draft.getByLabel('料號',{exact:true}).inputValue(),'');await shot('02-order',draft.getByLabel('料號',{exact:true}));
  await p.getByRole('button',{name:'取消新增',exact:true}).click();
  await p.locator('#field-button').click();
  const newField=p.locator('#orders-controls form');await newField.waitFor({state:'visible'});assert.equal(await newField.locator('input[name="label"]').inputValue(),'');await shot('08-column',newField);
  await newField.locator('[data-grid-close]').click();
  await p.locator('#order-export-button').click();
  await p.locator('#order-export-scope').waitFor({state:'visible'});assert.equal(await p.locator('#order-export-scope').inputValue(),'filtered');await shot('04-export',p.locator('#dialog-body'));
  await p.locator('#order-export-cancel').click();
  await p.getByRole('button',{name:'料號庫',exact:true}).click();await p.locator('#cat-create').click();
  const classForm=p.locator('#class-editor');await classForm.waitFor({state:'visible'});assert.equal(await classForm.locator('input[name="className"]').inputValue(),'');assert.equal(await classForm.locator('select[name="kind"]').inputValue(),'model');await shot('09-class',classForm.locator('input[name="className"]'));
  await p.locator('#close-dialog').click();
  const after=await p.evaluate(()=>fetch('/api/state').then(r=>r.json()));assert.deepEqual(after,before);assert.equal(outward,0);assert.equal(writes,0);assert.deepEqual(errors,[]);
  checks.push({mode,actualBlankPartNumber:true,actualBlankPrice:true,actualNoOrder:true,outward,writes});
 }finally{await context?.close();await browser?.close();await new Promise(ok=>server.close(ok));await unlink(dbPath);}
}
assert.equal(captures.length,correctionOnly?2:10);await writeFile(join(out,'capture.json'),JSON.stringify({schema:'parts-actual-intent-controls-neutral-v1',commit:process.env.GITHUB_SHA,source,noInventedPartNumberPriceOrOrder:true,checks,captures},null,2)+'\n',{flag:'wx'});
