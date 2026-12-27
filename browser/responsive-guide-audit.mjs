import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {app} from '../server.mjs';
import {workbookFixture} from './material-fixture.mjs';
import {mkdir,readdir,writeFile,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
const out=process.env.SOP_CAPTURE_DIR;if(!out)throw Error('Specify hosted capture directory');await mkdir(out,{recursive:true});assert.deepEqual(await readdir(out),[]);
const H=b=>createHash('sha256').update(b).digest('hex'),captures=[],source={index:H(await readFile('public/index.html')),app:H(await readFile('public/app.mjs')),model:H(await readFile('public/model.mjs'))};
const guideReceipt=JSON.parse(await readFile('illustrated-sop/capture.json','utf8')).currentGuide;const responsive=[];for(const [mode,engine,width] of [[chromium,'chromium'],[webkit,'webkit']].flatMap(([b,n])=>[320,375,390,430].map(w=>[n+'-'+w,b,w]))){
 const server=app(':memory:');await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
 let browser,context;
 try{browser=await engine.launch();context=await browser.newContext({viewport:{width,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1,serviceWorkers:'block',acceptDownloads:true});
 let outward=0;const errors=[];await context.route(/^https?:/,r=>{if(r.request().url().startsWith(origin+'/'))return r.continue();outward++;return r.abort();});
 const p=await context.newPage();p.on('pageerror',e=>errors.push(e.name));await p.goto(origin);
 async function shot(file,target,label){
  // No duplicate action capture: assert actual control remains visible/tappable.
  await target.scrollIntoViewIfNeeded();const b=await target.boundingBox(),v=p.viewportSize();assert.ok(b&&v&&b.x>=-1&&b.x+b.width<=v.width+2&&b.y>=-1&&b.y+b.height<=v.height+2,mode+' control '+file+' '+JSON.stringify(b));
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),v.width,mode+' page overflow '+file);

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
 await p.goto(origin+'/sop/index.html');const rows=await p.locator('.desktop .operation-context').all();assert.equal(rows.length,5);assert.equal(await p.locator('.mobile figcaption').filter({hasText:'手機操作：'}).count(),5);
 for(const q of guideReceipt.captures){const context=p.locator('.operation-context').filter({has:p.locator('img[src="images/'+q.name+'"]')});assert.equal(await context.count(),1);const observed=await context.evaluate(el=>{const i=el.querySelector('img'),r=i.getBoundingClientRect();return {width:Number(i.dataset.cssWidth),natural:[i.naturalWidth,i.naturalHeight],frames:[...el.querySelectorAll('.actual-red-frame')].map(e=>{const b=e.getBoundingClientRect();return [(b.x-r.x)/r.width*i.naturalWidth,(b.y-r.y)/r.height*i.naturalHeight,b.width/r.width*i.naturalWidth,b.height/r.height*i.naturalHeight]}),display:[r.width,r.height]}});assert.equal(observed.width,q.cssWidth);assert.deepEqual(observed.natural,q.dimensions);assert.equal(observed.frames.length,q.frames.length);for(let j=0;j<q.frames.length;j++)for(let k=0;k<4;k++)assert.ok(Math.abs(observed.frames[j][k]-q.frames[j][k])<=1.5*q.dimensions[k%2]/observed.display[k%2],mode+' actual frame '+q.name);}
 for(const [i,row] of rows.entries()){await row.scrollIntoViewIfNeeded();const q=await row.evaluate(el=>{const i=el.querySelector('img'),b=el.getBoundingClientRect(),r=i.getBoundingClientRect();return {width:b.width,height:b.height,ratio:r.width/r.height,expected:i.naturalWidth/i.naturalHeight,loaded:i.complete&&i.naturalWidth>0}});assert.ok(q.loaded&&q.width>=width-60&&q.height>100&&Math.abs(q.ratio-q.expected)<.02,mode+' full guide context '+i+' '+JSON.stringify(q));if(width===390&&process.env.SOP_CAPTURE_VISUAL==="1"){const png=await row.locator("../..").screenshot({scale:'css'}),file=mode+'-context-'+i+'.png';await writeFile(join(out,file),png);captures.push({name:file,sha256:H(png),bytes:png.length});}}
 for(const img of await p.locator('.mobile .operation-context img').all()){const q=await img.evaluate(i=>({ready:i.complete&&i.naturalWidth>0,ratio:i.getBoundingClientRect().width/i.getBoundingClientRect().height,expected:i.naturalWidth/i.naturalHeight,scale:i.getBoundingClientRect().width/Number(i.dataset.cssWidth)}));assert.ok(q.ready&&Math.abs(q.ratio-q.expected)<.02&&q.scale>=.65);}assert.equal(await p.locator('a[href^="images/"]').count(),0);
 if(width===430&&process.env.SOP_CAPTURE_VISUAL==='1'){const dp=await browser.newPage({viewport:{width:1280,height:900}});try{await dp.goto(origin+'/sop/index.html');const pairs=await dp.locator('.operation-pair').all();assert.equal(pairs.length,5);for(const [i,pair] of pairs.entries()){const img=pair.locator('.desktop img');const q=await img.evaluate(i=>({ready:i.complete&&i.naturalWidth>0,scale:i.getBoundingClientRect().width/Number(i.dataset.cssWidth),ratio:i.getBoundingClientRect().width/i.getBoundingClientRect().height,expected:i.naturalWidth/i.naturalHeight}));assert.ok(q.ready&&q.scale>=.55&&Math.abs(q.ratio-q.expected)<.02);const png=await pair.screenshot({scale:'css'}),file=mode+'-desktop-context-'+i+'.png';await writeFile(join(out,file),png);captures.push({name:file,sha256:H(png),bytes:png.length});}}finally{await dp.close();}}
 assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),width,mode+' guide overflow');responsive.push({mode,width,actualOrder:true,actualArrival:true,actualExcel:true,guide:true,outward});

 }finally{await context?.close();await browser?.close();await new Promise(r=>server.close(r));}
}
await writeFile(join(out,'capture.json'),JSON.stringify({schema:'parts-guide-dual-synthetic-v1',source,commit:process.env.GITHUB_SHA,syntheticOnly:true,physicalPhone:false,outwardRequests:0,errors:0,captureScope:'actual-mobile-app-and-guide',responsive,captures},null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({actualCaptured:captures.length,syntheticOnly:true,outwardRequests:0,errors:0}));
