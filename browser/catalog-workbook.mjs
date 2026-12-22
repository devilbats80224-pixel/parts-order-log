import assert from 'node:assert/strict';
import {chromium,webkit} from 'playwright';
import {unzipSync,strFromU8} from 'fflate';
import {pathToFileURL} from 'node:url';
import {app} from '../server.mjs';
import {layout} from '../public/model.mjs';
import {catalogWorkbookFixture} from './catalog-workbook-fixture.mjs';
const old=process.env.PARTS_WORKBOOK_OLD_DIST;
const server=app(':memory:',old?{siteRoot:()=>pathToFileURL(old.replace(/\/$/,'')+'/')}:{});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;
const get=async a=>{
 const r=await fetch(origin+'/api/state',a?{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(a)}:undefined);
 assert.ok(r.ok,'synthetic state action expected success '+r.status);
 return r.json();
};
const chromeOptions=process.env.PARTS_CHROME_EXECUTABLE?{executablePath:process.env.PARTS_CHROME_EXECUTABLE}:{};
const ranges=process.env.PARTS_WORKBOOK_DESKTOP_ONLY==='1'||old?[false]:[true,false];
const mobileDriver=process.env.PARTS_WEBKIT_DRIVER?(await import(process.env.PARTS_WEBKIT_DRIVER)).default.webkit:webkit;
let browser;
try{
 const offer=await get({type:'part',name:'Another old offer',vendor:'EXISTING-P',internal:'DEMO-T-101',machine:'TA',price:'12.34'});
 const second=offer.parts.at(-1);
 const field=(await get({type:'field',scope:'orders',label:'外部追蹤碼'})).fields[0];
 const existing=await get(),fields=layout(existing),moved=[{id:field.id,label:'改名後追蹤碼'},...fields.filter(x=>x.id!==field.id)];
 await get({type:'column-layout',scope:'orders',expected:fields,columns:moved});
 await get({type:'create',rows:[{partId:'sample-a',qty:2,mr:'000031',po:'000041',eta:'2027-01-20',custom:{[field.id]:'=0012'}},{partId:'sample-b',qty:3}]});
 await get({type:'create',rows:[{partId:'sample-c',qty:1}]});
 for(const isMobile of ranges){
  browser=await (isMobile?mobileDriver.launch():chromium.launch(chromeOptions));
  const page=await browser.newPage(isMobile?{viewport:{width:375,height:812},isMobile:true,hasTouch:true,acceptDownloads:true}:{acceptDownloads:true});
  page.setDefaultTimeout(7000);
  await page.goto(origin);
  const exportButton=page.getByRole('button',{name:'匯出訂單 Excel',exact:true});
  await page.getByRole('button',{name:'料號庫',exact:true}).click();
  const importButton=page.getByRole('button',{name:'匯入料號庫 Excel',exact:true});
  if(old){
   assert.equal(await importButton.count(),0);assert.equal(await page.locator('#order-export-button').count(),0);
   console.log('Exact previous package red: catalog Excel entry and order export missing.');
   await browser.close();browser=null;continue;
  }
  assert.equal(await importButton.count(),1);
  let writes=0;page.on('request',r=>{if(r.method()==='POST'&&r.url()===origin+'/api/state')writes++;});
  if(isMobile||ranges.length===1){
   const start=await get();
   await importButton.click();
   await page.locator('#catalog-excel-file').setInputFiles({name:'fixture.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:catalogWorkbookFixture()});
   await page.locator('#catalog-excel-sheet').selectOption('1');
   assert.equal(await page.locator('#catalog-excel-head').inputValue(),'1');
   await page.locator('[data-catalog-map="7"]').selectOption('new:7');
   await page.locator('#catalog-excel-preview').click();
   const valid=page.locator('[data-catalog-row="0"]'), ambiguous=page.locator('[data-catalog-row="1"]'), missing=page.locator('[data-catalog-row="2"]');
   await ambiguous.waitFor();
   assert.match(await ambiguous.locator('[data-catalog-row-status]').innerText(),/明確選/);
   assert.match(await missing.locator('[data-catalog-row-status]').innerText(),/新增時請填品名/);
   assert.equal(writes,0,'file selection and preview send no API writes');
   await valid.getByText('查看或補填欄位／分類').click();
   assert.equal(await valid.locator('[data-catalog-value="vendor"]').inputValue(),'00012');
   assert.equal(await valid.locator('[data-catalog-value="price"]').inputValue(),'25.40');
   await valid.locator('[data-catalog-create-path]').check();
   await valid.locator('[data-catalog-include]').check();
   const target=ambiguous.locator('[data-catalog-choice]');
   assert.equal(await target.locator('option').count(),4,'two old offers require explicit selection');
   await target.selectOption('sample-a');
   assert.match(await ambiguous.locator('[data-catalog-row-status]').innerText(),/125.00 → 99.05/);
   assert.equal(writes,0);
   if(!await ambiguous.locator('[data-catalog-include]').isChecked())await ambiguous.locator('[data-catalog-include]').check();
   const submitted=page.waitForResponse(r=>r.url()===origin+'/api/state'&&r.request().method()==='POST',{timeout:3000}).catch(()=>null);
   await page.locator('#catalog-confirm').click();
   const response=await submitted;
   assert.ok(response, 'confirmation must submit once; form status '+await page.locator('#form-error').textContent());
   assert.ok(response.ok(), 'valid exact synthetic rows rejected: '+JSON.stringify((await response.json()).error));
   await page.getByText('已匯入料號庫：新增 1 筆、更新 1 筆。',{exact:true}).waitFor();
   assert.equal(writes,1,'only confirmed projected JSON rows are sent');
   const state=await get(), item=state.parts.find(p=>p.vendor==='00012');
   assert.ok(item&&item.cents===2540);assert.equal(item.name,'另一家供應商');
   assert.equal(item.custom[state.catalogFields.find(x=>x.label==='料架').id],'架位A');
   assert.deepEqual(state.parts.find(p=>p.id===second.id),second,'other supplier offer must stay untouched');
   assert.equal(state.parts.find(p=>p.id==='sample-a').custom[state.catalogFields.find(x=>x.label==='料架').id],'選明確對象');
   assert.equal(state.parts.find(p=>p.id==='sample-a').cents,9905);
   assert.equal(state.orders.find(o=>o.partId==='sample-a').unitCents,12500,'historic order price is never rewritten');
   assert.ok(state.catalogClasses.find(c=>c.id===item.classIds[0]&&c.label==='Chamber A'));
   assert.equal(state.parts.some(p=>p.internal==='BAD-INTERNAL'),false);
   assert.deepEqual(state.orders,start.orders);
   await importButton.click();
   await page.locator('#catalog-excel-file').setInputFiles({name:'fixture-stale.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:catalogWorkbookFixture()});
   await page.locator('#catalog-excel-sheet').selectOption('1');await page.locator('#catalog-excel-preview').click();
   const stale=page.locator('[data-catalog-row="1"]');await stale.locator('[data-catalog-choice]').selectOption('sample-a');
   const current=await get({type:'edit-catalog-row',id:'sample-a',baseRevision:state.revision,patch:{name:'守住別人的更新'}});
   const conflicted=page.waitForResponse(r=>r.url()===origin+'/api/state'&&r.request().method()==='POST');
   await page.locator('#catalog-confirm').click();
   assert.ok(!(await conflicted).ok(),'stale preview may not save');
   assert.match(await page.locator('#form-error').textContent(),/另一個人/);
   assert.equal(await stale.locator('[data-catalog-choice]').inputValue(),'sample-a','preview remains available after conflict');
   assert.deepEqual(await get(),current,'no partial write after revision conflict');
   await page.locator('#close-dialog').click();
  }
  await page.getByRole('button',{name:'訂單追蹤',exact:true}).click();
  await page.locator('#search').fill('DEMO-T-101');
  const beforeDownload=writes;
  const download=async trigger=>{
   await trigger();
   const event=page.waitForEvent('download');await page.locator('#order-export-download').click();
   const file=await event;
   assert.match(file.suggestedFilename(),/\.xlsx$/u);
   const buffers=[];for await(const chunk of await file.createReadStream())buffers.push(chunk);
   const data=unzipSync(Buffer.concat(buffers));
   assert.ok(data['[Content_Types].xml']&&data['xl/worksheets/sheet2.xml']);
   // Independent XML reader, not the writer or its helpers. Open the actual
   // WebKit/Chromium download and reconstruct typed cells by native DOMParser.
   return page.evaluate(sheets=>sheets.map(xml=>{
    const doc=new DOMParser().parseFromString(xml,'application/xml');
    if(doc.querySelector('parsererror, f, hyperlink'))throw Error('Invalid or executable workbook content');
    return Array.from(doc.getElementsByTagNameNS('*','row'),row=>Array.from(row.children,cell=>{
     const text=cell.getElementsByTagNameNS('*','t')[0]?.textContent;
     const value=cell.getElementsByTagNameNS('*','v')[0]?.textContent;
     return text!==undefined?text:value===undefined?'':Number(value);
    }));
   }),[strFromU8(data['xl/worksheets/sheet1.xml']),strFromU8(data['xl/worksheets/sheet2.xml'])]);
  };
  const [filtered,summary]=await download(()=>exportButton.click());
  assert.equal(filtered[0][0],'改名後追蹤碼');assert.equal(filtered[1][0],'=0012','formula-looking custom content is an inline literal');
  assert.equal(filtered[1][filtered[0].indexOf('MR 單號')],'000031');
  assert.equal(filtered[1][filtered[0].indexOf('PO 單號')],'000041');
  assert.equal(filtered[1][filtered[0].indexOf('預計交期')],'2027-01-20');
  assert.equal(filtered[1][filtered[0].indexOf('單價')],125);
  assert.match(filtered[1][filtered[0].indexOf('開單時間（台灣）')],/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/u);
  assert.equal(filtered.length,2);assert.equal(summary[1][summary[0].indexOf('匯出列數')],1);
  assert.equal(summary[1][summary[0].indexOf('批次總列數')],2);
  assert.equal(summary[1][summary[0].indexOf('匯出列小計')],250);
  assert.notEqual(summary[1][summary[0].indexOf('整批小計')],250);
  const [whole,wholeSummary]=await download(()=>page.getByRole('button',{name:'匯出整張單 Excel',exact:true}).click());
  assert.equal(whole.length,3);assert.ok(whole.flat().includes('DEMO-T-102'));assert.ok(!whole.flat().includes('DEMO-T-103'));
  assert.equal(wholeSummary[1][wholeSummary[0].indexOf('匯出列小計')],wholeSummary[1][wholeSummary[0].indexOf('整批小計')]);
  const [all]=await download(async()=>{await exportButton.click();await page.locator('#order-export-scope').selectOption('all');});
  assert.equal(all.length,4);assert.ok(all.flat().includes('DEMO-T-103'));
  assert.equal(writes,beforeDownload,'exports do not write the catalog or orders');
  await browser.close();browser=null;
  console.log((isMobile?'Mobile WebKit':'Desktop Chromium')+' actual packaged workbook routes passed.');
 }
}finally{await browser?.close();await new Promise(r=>server.close(r));}
