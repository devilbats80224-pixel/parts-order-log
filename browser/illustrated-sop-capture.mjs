import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {app} from '../server.mjs';
import {workbookFixture} from './material-fixture.mjs';
import {mkdir,readdir,writeFile,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
const out=process.env.SOP_CAPTURE_DIR;if(!out)throw Error('Specify hosted capture directory');await mkdir(out,{recursive:true});assert.deepEqual(await readdir(out),[]);
const H=b=>createHash('sha256').update(b).digest('hex'),captures=[],source={index:H(await readFile('public/index.html')),app:H(await readFile('public/app.mjs')),model:H(await readFile('public/model.mjs'))};
for(const mobile of [false,true]){
 const mode=mobile?'mobile':'desktop',server=app(':memory:');await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
 let browser,context;
 try{browser=await (mobile?webkit:chromium).launch();context=await browser.newContext({...mobile?devices['iPhone 13']:{viewport:{width:1280,height:840}},serviceWorkers:'block',acceptDownloads:true});
 let outward=0;const errors=[];await context.route(/^https?:/,r=>{if(r.request().url().startsWith(origin+'/'))return r.continue();outward++;return r.abort();});
 const p=await context.newPage();p.on('pageerror',e=>errors.push(e.name));await p.goto(origin);
 async function shot(file,target,label){
  if(!file.startsWith("04-"))return; // retain previously authenticated fourteen valid operation shots
  await target.scrollIntoViewIfNeeded();let b=await target.boundingBox();const v=p.viewportSize();assert.ok(b&&v);
  if(b.y<25||b.y+b.height>v.height-5){await target.evaluate(el=>el.scrollIntoView({block:'center',inline:'center'}));b=await target.boundingBox();}
  assert.ok(b&&b.x>=0&&b.y>=0&&b.x+b.width<=v.width+2&&b.y+b.height<=v.height+2,'visible callout '+file);
  await p.evaluate(({b,label})=>{const box=document.createElement('div');box.id='guide-callout';Object.assign(box.style,{position:'fixed',zIndex:'2147483647',pointerEvents:'none',boxSizing:'border-box',border:'3px solid #c92026',borderRadius:'6px',left:Math.max(0,b.x-2)+'px',top:Math.max(0,b.y-2)+'px',width:(b.width+4)+'px',height:(b.height+4)+'px'});const tag=document.createElement('span');Object.assign(tag.style,{position:'absolute',left:'0',top:b.y<28?'0px':'-22px',background:'#c92026',color:'#fff',font:'bold 12px sans-serif',padding:'2px 4px',whiteSpace:'nowrap'});tag.textContent=label;box.append(tag);const dialog=document.querySelector('dialog[open]');assertModal(dialog);(dialog||document.body).append(box);function assertModal(d){if(!d)throw Error('Actual Excel dialog not open');}},{b,label});
  const prior=await target.evaluate(el=>{const x=[el.style.outline,el.style.outlineOffset];el.style.outline='3px solid #c92026';el.style.outlineOffset='1px';return x;});
  const name=file+'-'+mode+'.png',png=await p.screenshot({scale:'css',animations:'disabled'});await p.evaluate(()=>document.getElementById('guide-callout')?.remove());await target.evaluate((el,x)=>{el.style.outline=x[0];el.style.outlineOffset=x[1];},prior);assert.ok(png.length>9000);await writeFile(join(out,name),png,{flag:'wx'});
  captures.push({name,sha256:H(png),bytes:png.length,dimensions:[png.readUInt32BE(16),png.readUInt32BE(20)],mode});
 }
 await p.getByRole('button',{name:'料號庫',exact:true}).click();await p.locator('#part-search').fill('DEMO-T-101');await p.locator('#parts [data-part-id]').filter({hasText:'清潔墊（示範）'}).waitFor();
 await shot('01-library',p.locator('#part-search'),'① 查料號');await shot('01-add',p.locator('#part-button'),'① 新增料件');
 await p.getByRole('button',{name:'訂單追蹤',exact:true}).click();await shot('02-new',p.locator('#new-top'),'② 新增訂單');await p.locator('#new-top').click();
 const row=p.locator('[data-row="0"]');await row.getByLabel('機型',{exact:true}).fill('教學示範機型');await row.getByLabel('料號',{exact:true}).fill('DEMO-T-101');await row.getByText('清潔墊（示範） · NT$ 125.00').waitFor();await row.getByLabel('數量').fill('3');await row.getByText('這筆小計：NT$ 375.00').waitFor();await p.evaluate(()=>document.activeElement?.blur());
 await shot('02-order',row.getByLabel('料號',{exact:true}),'② 料號帶入');const save=p.getByRole('button',{name:'儲存訂單'});await shot('02-save',save,'② 儲存訂單');await save.click();await p.getByText('已新增 1 筆訂單。').waitFor();
 const order=p.locator('#orders tbody tr').filter({hasText:'清潔墊（示範）'});await order.waitFor();await p.getByLabel('搜尋訂單').fill('DEMO-T-101');await shot('03-track',p.getByLabel('搜尋訂單'),'③ 搜尋訂單');
 const arrived=order.getByRole('checkbox',{name:'已到料'});await shot('03-received',arrived,'③ 已到料');await arrived.check();await order.and(p.locator('.received')).waitFor();await p.getByLabel('搜尋訂單').fill('');
 await p.getByRole('button',{name:'匯入領料單 Excel'}).click();const file=p.locator('#editor[open] #material-file');await file.waitFor();await shot('04-import',file,'④ 選擇 Excel');await file.setInputFiles({name:'synthetic-material.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:workbookFixture()});await p.getByLabel('工作表').selectOption('1');const preview=p.getByRole('button',{name:'預覽帶入內容'});await shot('04-preview',preview,'④ 預覽欄位');await preview.click();await p.locator('[data-material-row="0"]').waitFor();
 // Guide does not apply ambiguous matching or overwrite existing orders.
 await p.keyboard.press('Escape');if(await p.locator('#editor[open]').isVisible()){const cancel=p.getByRole('button',{name:'取消',exact:true});if(await cancel.count()===1)await cancel.click();}
 await p.locator('#editor[open]').waitFor({state:'hidden'});await p.getByRole('button',{name:'匯出訂單 Excel'}).click();const dl=p.locator('#order-export-download');await shot('04-export',dl,'④ 下載 Excel');const [download]=await Promise.all([p.waitForEvent('download'),dl.click()]);assert.ok(download.suggestedFilename().endsWith('.xlsx'));const bytes=await readFile(await download.path());assert.ok(bytes.length>400);await download.delete();
 assert.equal(outward,0);assert.deepEqual(errors,[]);
 }finally{await context?.close();await browser?.close();await new Promise(r=>server.close(r));}
}
await writeFile(join(out,'capture.json'),JSON.stringify({schema:'parts-guide-dual-synthetic-v1',source,commit:process.env.GITHUB_SHA,syntheticOnly:true,physicalPhone:false,outwardRequests:0,errors:0,captureScope:'excel-dialog-correction',captures},null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({actualCaptured:captures.length,syntheticOnly:true,outwardRequests:0,errors:0}));
