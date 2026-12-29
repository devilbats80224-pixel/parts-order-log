import assert from 'node:assert/strict';
import {readFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {chromium,webkit} from 'playwright';
import {app} from '../server.mjs';
const server=app(':memory:');await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;
const previous=process.env.PARTS_OLD_WORKSPACE;
const capture=process.env.PARTS_DAILY_CAPTURE_DIR;
async function orderTools(p){return p.locator('#orders-pane > .tools > button:visible').allTextContents();}
const expected=['匯入領料單 Excel','匯出訂單 Excel','欄位設定','已刪除訂單'];
try{
 for (const [engine,type,viewport] of [[chromium,'desktop',{width:1280,height:800}],[webkit,'mobile',{width:390,height:844}]]){
  const b=await engine.launch(),p=await b.newPage({viewport,...(type==='mobile'?{isMobile:true,hasTouch:true}:{})});
  try{
   if(previous){
    const html=await readFile(previous,'utf8');await p.route(origin+'/old',r=>r.fulfill({contentType:'text/html',body:html}));
    await p.route('**/*.mjs',r=>r.abort());await p.goto(origin+'/old');
    const actual=await orderTools(p);assert.equal(actual.length,5,'old exact deployed-source page must expose five action buttons');
    assert.throws(()=>assert.deepEqual(actual,expected));console.log(type+' RED exact old: '+JSON.stringify(actual));
    await p.unroute('**/*.mjs');await p.unroute(origin+'/old');
   }
   await p.goto(origin);await p.getByRole('button',{name:'全部',exact:false}).first().waitFor();
   await p.waitForFunction(()=>document.documentElement.dataset.partsRole==='local');
   assert.deepEqual(await orderTools(p),expected);assert.equal(await p.locator('#counts').count(),0);
   assert.equal(await p.locator('#shown-release').isVisible(),false);
   assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),viewport.width);
   if(capture){await mkdir(capture,{recursive:true});await p.screenshot({path:join(capture,type+'-orders.png')});}
   await p.getByRole('button',{name:'欄位設定'}).click();await p.getByLabel('新欄位名稱').fill('測試欄位 '+type);
   await p.getByRole('button',{name:'加入欄位'}).click();await p.getByText('已加入自訂欄位。',{exact:true}).waitFor();
   await p.getByRole('button',{name:'料號庫',exact:true}).click();
   assert.deepEqual(await p.locator('#parts-pane > .tools > button:visible').allTextContents(),['匯入料號庫 Excel','欄位設定','已刪除料件','＋ 新增料件']);
   await p.locator('#part-search').fill('DEMO-T-101');await p.locator('#parts [data-part-id]').filter({hasText:'清潔墊（示範）'}).waitFor();
   await p.getByRole('button',{name:'欄位設定'}).click();await p.getByLabel('新欄位名稱').fill('架位 '+type);
   await p.getByRole('button',{name:'加入欄位'}).click();await p.getByText('已加入自訂欄位。',{exact:true}).waitFor();
   await p.getByRole('button',{name:'已刪除料件'}).click();await p.getByText('沒有可還原的項目。',{exact:true}).waitFor();
   assert.equal(await p.locator('#parts-controls [data-grid-restore]').count(),0);await p.locator('#parts-controls').getByRole('button',{name:'關閉',exact:true}).click();
   if(capture)await p.screenshot({path:join(capture,type+'-catalog.png')});
   console.log(type+' GREEN direct action groups, search, field write, part recycle and zero overflow');
  }finally{await b.close();}
 }
}finally{await new Promise(r=>server.close(r));}
