import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {app} from '../server.mjs';
function respond(page,answers){
 const listener=async d=>{
  const answer=answers.shift();assert.ok(answer,'unexpected dialog');
  assert.equal(d.type(),answer.type);if(answer.match)assert.match(d.message(),answer.match);
  if(!answers.length)page.off('dialog',listener);
  if(answer.value===null)await d.dismiss();else await d.accept(answer.value);
 };
 page.on('dialog',listener);
}
for(const mobile of [false,true]){
 const mode=mobile?'mobile':'desktop',server=app(':memory:');
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const base='http://127.0.0.1:'+server.address().port;let engine,context;
 try{
  engine=await (mobile?webkit:chromium).launch();
  context=await engine.newContext({...mobile?devices['iPhone 13']:{viewport:{width:1280,height:900}},serviceWorkers:'block'});
  const page=await context.newPage();page.setDefaultTimeout(10000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
  let outward=0;await context.route(/^https?:/,r=>{if(r.request().url().startsWith(base+'/'))return r.continue();outward++;return r.abort();});
  const post=async data=>{const r=await page.request.post(base+'/api/state',{data});assert.equal(r.status(),200);return r.json();};
  const read=async()=>{const r=await page.request.get(base+'/api/state');assert.equal(r.status(),200);return r.json();};
  const first=await post({type:'create',rows:[{partId:'sample-a',qty:1},{partId:'sample-a',qty:2}],batchNote:'SYNTHETIC ONLY'});
  const id=first.orders[0].batchId;
  const initial=await post({type:'create',rows:[{partId:'sample-b',qty:1}]});
  const number=initial.orderNumbers[id],label='第 '+number+' 單';
  await page.goto(base);const batch=page.locator('[data-batch-id="'+id+'"]'),del=batch.getByRole('button',{name:label+'刪除整張訂單',exact:true});
  await del.waitFor();assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  const trash=page.getByRole('region',{name:'已刪除訂單'}),open=page.getByRole('button',{name:'已刪除訂單',exact:true});
  const photo=async name=>{if(process.env.PARTS_BATCH_CAPTURE_DIR){await mkdir(process.env.PARTS_BATCH_CAPTURE_DIR,{recursive:true});await trash.scrollIntoViewIfNeeded();await page.screenshot({path:join(process.env.PARTS_BATCH_CAPTURE_DIR,name+'-'+mode+'.png')});}};
  // Empty identity cannot cause even a soft delete.
  respond(page,[{type:'confirm',match:/2 筆/,value:undefined},{type:'prompt',match:/姓名或工號/,value:'   '}]);
  await del.click();await page.getByText('請填寫有效的姓名或工號。',{exact:true}).waitFor();assert.deepEqual(await read(),initial);
  respond(page,[{type:'confirm',match:/2 筆/,value:undefined},{type:'prompt',match:/姓名或工號/,value:'TEST-E001'}]);
  await del.click();await page.getByText('已刪除整張訂單，可還原。',{exact:true}).waitFor();await open.click();
  const card=trash.locator('.trash-card');await card.getByText(label+'（整張訂單・2 筆）').waitFor();
  assert.match(await card.textContent(),/刪除人：TEST-E001（自填）；刪除時間：\d{4}-\d{2}-\d{2}/);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await photo('order-trash-visible');
  const removed=await read();assert.equal(removed.orders.some(o=>o.batchId===id),false);
  const purge=card.getByRole('button',{name:'永久刪除',exact:true});
  respond(page,[{type:'confirm',match:/永久刪除.*2 筆.*無法還原/,value:null}]);await purge.click();assert.deepEqual(await read(),removed);
  respond(page,[{type:'prompt',match:/姓名或工號/,value:'TEST-E002'}]);await card.getByRole('button',{name:'還原'+label+'（2 筆）',exact:true}).click();
  await del.waitFor();assert.equal((await read()).orderNumbers[id],number);
  await trash.getByRole('button',{name:'關閉',exact:true}).click();
  // Independently removed row remains separate from a subsequent whole-order purge.
  const row=batch.locator('[data-order-id]').first(),rowId=await row.getAttribute('data-order-id');
  respond(page,[{type:'confirm',value:undefined},{type:'prompt',value:'TEST-E003'}]);await row.getByRole('button',{name:/移除/}).click();
  await page.getByText('已移除一列，可還原。',{exact:true}).waitFor();
  respond(page,[{type:'confirm',match:/1 筆/,value:undefined},{type:'prompt',value:'TEST-E004'}]);await del.click();
  await page.getByText('已刪除整張訂單，可還原。',{exact:true}).waitFor();await open.click();
  const group=trash.locator('.trash-card').filter({hasText:'整張訂單・1 筆'}),single=trash.locator('.trash-card').filter({hasText:'單列'});
  assert.equal(await single.getByRole('button',{name:/還原列/}).isDisabled(),true);
  respond(page,[{type:'confirm',match:/永久刪除.*1 筆.*無法還原/,value:undefined},{type:'prompt',value:'TEST-E005'}]);
  await group.getByRole('button',{name:'永久刪除',exact:true}).click();
  await page.getByText('已永久刪除，無法還原。',{exact:true}).waitFor();assert.equal(await group.count(),0);
  assert.equal((await read()).removedOrders.find(r=>r.record.id===rowId).actor,'TEST-E003');
  assert.equal(await single.getByRole('button',{name:/還原列/}).isEnabled(),true);
  await trash.getByText(/永久刪除整單.*TEST-E005/).waitFor();await photo('order-trash-purge-audit');
  respond(page,[{type:'confirm',match:/永久刪除.*1 筆.*無法還原/,value:undefined},{type:'prompt',value:'TEST-E006'}]);
  await single.getByRole('button',{name:'永久刪除',exact:true}).click();
  await trash.getByText(/永久刪除單列.*TEST-E006/).waitFor();
  const final=await read();assert.equal(final.removedOrders.length,0);assert.deepEqual(final.parts,initial.parts);
  assert.deepEqual(final.orders,initial.orders.filter(o=>o.batchId!==id));
  assert.equal(final.orderNumbers[id],number);assert.equal(final.orderAudit.length,6);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  assert.equal(outward,0);assert.deepEqual(errors,[]);
  console.log(JSON.stringify({mode,actualSoftDelete:true,actualRestore:true,emptyActorDenied:true,cancelPurgeUnchanged:true,actualWholeAndSinglePurge:true,independentRowPreserved:true,audit6:true,noPageOverflow:true}));
 }finally{await context?.close();await engine?.close();await new Promise(r=>server.close(r));}
}
