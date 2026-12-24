import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {app} from '../server.mjs';
import {save} from '../public/model.mjs';
const require=createRequire(import.meta.url);
const engineName=process.env.PARTS_CALENDAR_ENGINE||'webkit';
const engines=require(process.env.PARTS_PLAYWRIGHT_MODULE||'playwright');
const server=app(':memory:');
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+server.address().port;
let engine;
try{
 const state=await (await fetch(base+'/api/state')).json();
 const item=(id,when,machine)=>({id,batchId:id,batchOpenedAt:when,createdAt:when,machine,name:'測試料件',vendor:'TEST-1',internal:'REF-1',qty:1,unitCents:10000,totalCents:10000,received:false,eta:'',mr:'',po:'',custom:{},version:1});
 state.orders=[
  item('fixture-date-3','2026-01-12T03:30:00Z','本月測試'),
  {...item('fixture-date-2','2026-01-01T02:00:00Z','一月首日'),received:true},
  {...item('fixture-date-1','2025-12-31T15:59:00Z','去年機台'),batchNote:'測試員：等供應商回覆'},
 ];
 engine=await engines[engineName].launch(process.env.PARTS_BROWSER_EXECUTABLE?{executablePath:process.env.PARTS_BROWSER_EXECUTABLE}:undefined);
 const page=await engine.newPage({viewport:{width:320,height:750},hasTouch:true,isMobile:true});
 let noteWrites=0;
 await page.route('**/api/state',r=>{
  if(r.request().method()==='POST'){
   const action=r.request().postDataJSON();assert.equal(action.type,'batch-note');noteWrites++;save(state,action);
  }
  return r.fulfill({json:state});
 });
 await page.goto(base);
 await page.locator('[data-batch-id="fixture-date-3"]').waitFor();
 const bounds=await page.locator('#orders-pane .tools').evaluate(el=>{
  const box=x=>{const r=x.getBoundingClientRect();return {l:r.left,r:r.right,t:r.top,b:r.bottom,w:r.width};};
  return {tools:box(el),from:box(el.querySelector('#order-from')),to:box(el.querySelector('#order-to')),next:box(el.querySelector('#material-import-button')),viewport:document.documentElement.clientWidth};
 });
 assert.ok(bounds.from.r<=bounds.to.l&&bounds.from.t===bounds.to.t&&bounds.to.r<=bounds.tools.r&&bounds.tools.r<=bounds.viewport&&bounds.next.w>0,
  '兩個開單日期必須同列、不互蓋，保持在 320px 畫面內：'+JSON.stringify(bounds));
 const number=page.locator('[data-batch-id="fixture-date-3"] [data-batch-reference]');
 assert.equal(await number.textContent(),'第 3 單','按全體開單先後編號，不顯示隨機批次字串');
 const year=page.locator('[data-period-toggle="y:2026"]');
 const month=page.locator('[data-period-toggle="m:2026-01"]');
 const first=page.locator('[data-period-toggle="d:2026-01-01"]');
 const saved=page.locator('[data-batch-id="fixture-date-2"]');
 assert.ok((await year.boundingBox()).height<=44,'收合摘要只用單行');
 assert.equal(await first.getAttribute('aria-expanded'),'false');
 await first.click();
 assert.equal(await saved.locator('[data-batch-reference]').textContent(),'第 2 單');
 assert.equal(await saved.locator('[data-order-id]').count(),1);
 for(const id of ['fixture-date-2','fixture-date-3']) {
  const ord=page.locator('[data-batch-id="'+id+'"]');
  assert.equal(await ord.locator('table thead th').first().getAttribute('data-column-head'),'machineModel');
  assert.equal(await ord.locator('table thead [data-column-head="vendor"]').textContent().then(s=>s.includes('廠商料號')),true,'每張展開的單各有可讀表頭');
 }
 await month.click();assert.equal(await first.count(),0);
 await month.click();assert.equal(await first.count(),1);
 await year.click();assert.equal(await month.count(),0);
 await page.locator('#search').fill('去年機台');
 const older=page.locator('[data-batch-id="fixture-date-1"]');
 assert.equal(await older.locator('[data-batch-reference]').textContent(),'第 1 單');
 assert.equal(await older.locator('[data-order-id]').count(),1);
 assert.equal(await older.locator('time').getAttribute('datetime'),'2025-12-31T15:59:00.000Z');
 assert.equal(await older.locator('time').textContent(),'2025-12-31 23:59');
 await older.getByRole('button',{name:'收合',exact:true}).click();
 assert.equal(await older.locator('[data-order-id]').count(),0);
 assert.equal(await older.locator('[data-order-note]').textContent(),'備註：測試員：等供應商回覆');
 await older.getByRole('button',{name:'第 1 單編輯備註',exact:true}).click();
 await older.getByLabel('訂單備註',{exact:true}).fill('已收到交期');
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'320px note editor stays within viewport');
 await older.getByRole('button',{name:'儲存備註',exact:true}).click();
 await page.getByText('訂單備註已儲存。',{exact:true}).waitFor();
 assert.equal(noteWrites,1);
 assert.equal(state.orders.find(o=>o.id==='fixture-date-1').batchNote,'已收到交期');
 assert.equal(state.orders.find(o=>o.id==='fixture-date-2').batchNote,undefined);
 await page.locator('#search').fill('已收到交期');
 assert.equal(await older.locator('[data-order-note]').textContent(),'備註：已收到交期');
 await page.locator('#search').fill('第1單');
 assert.equal(await older.locator('[data-order-id]').count(),1);
 assert.equal(await page.locator('[data-batch-id]').count(),1);
 await page.locator('#search').fill('');
 await page.getByRole('button',{name:'已到料',exact:true}).click();
 assert.equal(await page.locator('[data-batch-id]').count(),1);
 assert.equal(await page.locator('[data-batch-id="fixture-date-2"]').count(),1);
 await page.getByRole('button',{name:'未到料・待追蹤',exact:true}).click();
 assert.equal(await page.locator('[data-batch-id]').count(),2);
 state.orderNumbers={'fixture-date-3':3,'fixture-date-2':2};
 state.orders=state.orders.filter(o=>o.id!=='fixture-date-1');
 await page.reload();
 await page.locator('#search').fill('第 2 單');
 assert.equal(await page.locator('[data-batch-id="fixture-date-2"] [data-batch-reference]').textContent(),'第 2 單');
 assert.equal(await page.locator('[data-batch-id]').count(),1);
 console.log('Calendar: narrow date inputs, compact chronological order numbers, Taiwan day and nested collapse verified ('+engineName+')');
}finally{
 await engine?.close();
 await new Promise(r=>server.close(r));
}
