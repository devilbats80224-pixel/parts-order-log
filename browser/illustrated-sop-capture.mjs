import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {app} from '../server.mjs';
import {workbookFixture} from './material-fixture.mjs';
import {mkdir,readdir,writeFile,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
const out=process.env.SOP_CAPTURE_DIR;if(!out)throw Error('Specify hosted capture directory');await mkdir(out,{recursive:true});assert.deepEqual(await readdir(out),[]);
const H=b=>createHash('sha256').update(b).digest('hex'),captures=[],source={index:H(await readFile('public/index.html')),app:H(await readFile('public/app.mjs')),model:H(await readFile('public/model.mjs'))};
for(const mobile of (process.env.PARTS_TRACK_ONLY==='1'?[false]:[false,true])){
 const mode=mobile?'mobile':'desktop',server=app(':memory:');await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
 let browser,context;
 try{browser=await (mobile?webkit:chromium).launch();context=await browser.newContext({...mobile?devices['iPhone 13']:{viewport:{width:1280,height:840}},serviceWorkers:'block',acceptDownloads:true});
 let outward=0;const errors=[];await context.route(/^https?:/,r=>{if(r.request().url().startsWith(origin+'/'))return r.continue();outward++;return r.abort();});
 const p=await context.newPage();p.on('pageerror',e=>errors.push(e.name));await p.goto(origin);
 const css=await readFile('public/style.css','utf8'),fix='@media(min-width:521px){#orders-pane>.tools label:first-child{min-width:195px}}\n';
 assert.equal(css.split(fix).length,2);const oldCss=css.replace(fix,'');assert.equal(H(oldCss),'05ccde80ef481e5e44c12f342a22f05378aeb12a260affd72d18d76cf8b5abdf');
 const cssURL=u=>u.origin===origin&&u.pathname.endsWith('/style.css');
 const oldHandler=r=>r.fulfill({contentType:'text/css',body:oldCss});await context.route(cssURL,oldHandler);await p.reload();
 const searchMeasure=async()=>{const target=p.getByLabel('搜尋訂單');await target.fill('DEMO-T-101');return target.evaluate(e=>{const st=getComputedStyle(e),c=document.createElement('canvas').getContext('2d');c.font=st.font;const text=c.measureText(e.value).width,available=e.clientWidth-parseFloat(st.paddingLeft)-parseFloat(st.paddingRight)-22;return {width:e.clientWidth,text,available,fullPage:document.documentElement.scrollWidth<=innerWidth+1};});};
 const oldSearch=await searchMeasure();await context.unroute(cssURL,oldHandler);await p.reload();const fixedSearch=await searchMeasure();
 if(mobile)assert.deepEqual(fixedSearch,oldSearch,'mobile toolbar style must be unchanged');else{assert.ok(oldSearch.available<oldSearch.text,'old desktop search visually clips the example part number');assert.ok(fixedSearch.available>=fixedSearch.text&&fixedSearch.fullPage,'new desktop search must display entire part number without page overflow');}
 console.log(JSON.stringify({mode,oldSearch,fixedSearch}));await p.getByLabel('搜尋訂單').fill('');
 async function shot(file,target,label,others=[]){
  const needed=mobile?new Set(['01-add','02-save','04-import','04-preview']):new Set(['02-save','03-track','03-received','04-import','04-preview']);
  if(!needed.has(file)||process.env.PARTS_TRACK_ONLY==='1'&&!['03-track','03-received'].includes(file))return;
  if(!mobile&&['03-track','03-received'].includes(file)){const result=p.locator('#orders tbody tr').filter({hasText:'清潔墊（示範）'});await result.evaluate(e=>{const r=e.getBoundingClientRect();window.scrollBy(0,Math.max(0,r.bottom-innerHeight+70));});assert.equal(await result.evaluate(e=>{const r=e.getBoundingClientRect();return r.top>=0&&r.bottom+12<=innerHeight;}),true,'actual result row must be vertically visible');}
  await target.scrollIntoViewIfNeeded();const v=p.viewportSize(),targets=[target,...others],bounds=[];
  for(const t of targets){const b=await t.boundingBox();assert.ok(b&&v&&b.x>=-1&&b.y>=0&&b.x+b.width<=v.width+1&&b.y+b.height<=v.height+1,'visible verified control '+file);const hit=await t.evaluate(e=>{const r=e.getBoundingClientRect(),h=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return h===e||e.contains(h);});assert.equal(hit,true,'unobscured control '+file);if(!mobile&&['03-track','03-received'].includes(file))assert.ok(b.y+b.height+12<=v.height,'target and border comfortably visible');bounds.push(b);}
  // Multi-action order figure uses the guide's numbered HTML annotation layer;
  // keep this actual underlying view clean. Single-action screenshots need only a frame.
  if(file!=='02-save')await target.evaluate(e=>{const r=e.getBoundingClientRect(),d=document.querySelector('dialog[open]'),box=document.createElement('div');box.id='guide-callout';Object.assign(box.style,{position:'fixed',zIndex:'2147483647',pointerEvents:'none',boxSizing:'border-box',border:'3px solid #c92026',borderRadius:'6px',left:Math.max(0,r.x-2)+'px',top:Math.max(0,r.y-2)+'px',width:(r.width+4)+'px',height:(r.height+4)+'px'});(d||document.body).append(box);});
  const name=file+'-'+mode+'.png',png=await p.screenshot({scale:'css',animations:'disabled'});await p.evaluate(()=>document.getElementById('guide-callout')?.remove());assert.ok(png.length>9000);await writeFile(join(out,name),png,{flag:'wx'});
  captures.push({name,sha256:H(png),bytes:png.length,dimensions:[png.readUInt32BE(16),png.readUInt32BE(20)],mode,controls:bounds});
 }
 await p.getByRole('button',{name:'料號庫',exact:true}).click();await p.locator('#part-search').fill('DEMO-T-101');await p.locator('#parts [data-part-id]').filter({hasText:'清潔墊（示範）'}).waitFor();
 await shot('01-library',p.locator('#part-search'),'① 查料號');await shot('01-add',p.locator('#part-button'),'① 新增料件');
 await p.getByRole('button',{name:'訂單追蹤',exact:true}).click();await shot('02-new',p.locator('#new-top'),'② 新增訂單');await p.locator('#new-top').click();
 const row=p.locator('[data-row="0"]');await row.getByLabel('機型',{exact:true}).fill('教學示範機型');await row.getByLabel('料號',{exact:true}).fill('DEMO-T-101');await row.getByText('清潔墊（示範） · NT$ 125.00').waitFor();await row.getByLabel('數量').fill('3');await row.getByText('這筆小計：NT$ 375.00').waitFor();await p.evaluate(()=>document.activeElement?.blur());
 await shot('02-order',row.getByLabel('料號',{exact:true}),'② 料號帶入');const save=p.getByRole('button',{name:'儲存訂單'});await shot('02-save',save,'儲存訂單',[row.getByLabel('料號',{exact:true}),p.locator('#batch-total')]);await save.click();await p.getByText('已新增 1 筆訂單。').waitFor();
 const order=p.locator('#orders tbody tr').filter({hasText:'清潔墊（示範）'});await order.waitFor();await p.getByLabel('搜尋訂單').fill('DEMO-T-101');await shot('03-track',p.getByLabel('搜尋訂單'),'③ 搜尋訂單');
 const arrived=order.getByRole('checkbox',{name:'已到料'});await shot('03-received',arrived,'③ 已到料');await arrived.check();await order.and(p.locator('.received')).waitFor();await p.getByLabel('搜尋訂單').fill('');
 await p.getByRole('button',{name:'匯入領料單 Excel'}).click();const file=p.locator('#editor[open] #material-file');await file.waitFor();await shot('04-import',file,'④ 選擇 Excel');await file.setInputFiles({name:'synthetic-material.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:workbookFixture()});await p.getByLabel('工作表').selectOption('1');const preview=p.getByRole('button',{name:'預覽帶入內容'});await shot('04-preview',preview,'④ 預覽欄位');await preview.click();await p.locator('[data-material-row="0"]').waitFor();
 // Guide does not apply ambiguous matching or overwrite existing orders.
 await p.keyboard.press('Escape');if(await p.locator('#editor[open]').isVisible()){const cancel=p.getByRole('button',{name:'取消',exact:true});if(await cancel.count()===1)await cancel.click();}
 await p.locator('#editor[open]').waitFor({state:'hidden'});await p.getByRole('button',{name:'匯出訂單 Excel'}).click();const dl=p.locator('#order-export-download');await shot('04-export',dl,'④ 下載 Excel');const [download]=await Promise.all([p.waitForEvent('download'),dl.click()]);assert.ok(download.suggestedFilename().endsWith('.xlsx'));const bytes=await readFile(await download.path());assert.ok(bytes.length>400);await download.delete();
 assert.equal(outward,0);assert.deepEqual(errors,[]);
 }finally{await context?.close();await browser?.close();await new Promise(r=>server.close(r));}
}
await writeFile(join(out,'capture.json'),JSON.stringify({schema:'parts-guide-dual-synthetic-v1',source,commit:process.env.GITHUB_SHA,syntheticOnly:true,physicalPhone:false,outwardRequests:0,errors:0,captureScope:'exact-visual-correction',captures},null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({actualCaptured:captures.length,syntheticOnly:true,outwardRequests:0,errors:0}));
