import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {chromium,webkit} from 'playwright';
import {app} from '../server.mjs';
import {decodePartPhoto} from '../hosted/part-photo.mjs';
const server=app(':memory:');
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base='http://127.0.0.1:'+server.address().port;
const pictures=new Map(),writes=[];
let browser,other;
const seed=await fetch(base+'/api/state',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({type:'create',rows:[{partId:'sample-a',qty:1}]})});
assert.ok(seed.ok);
const initial=await seed.json();
async function client(engine,role,options){
 const p=await engine.newPage(options);p.setDefaultTimeout(8000);
 const errors=[];p.on('pageerror',e=>errors.push(e.message));p.fixtureErrors=errors;
 await p.route(base+'/api/access',r=>r.fulfill({json:{mode:'shared',role}}));
 // Independent frontend contract fixture; hosted integration independently
 // checks same-origin auth, persistence, validation and revocation on real DB.
 await p.route(base+'/api/part-photo**',async r=>{
  const req=r.request(),path=new URL(req.url()).pathname,method=req.method(),id=decodeURIComponent(path.slice('/api/part-photo/'.length));
  if(path==='/api/part-photo')return r.fulfill({json:{partIds:[...pictures.keys()]}});
  if(method==='GET')return pictures.has(id)?r.fulfill({body:pictures.get(id),contentType:'image/jpeg'}):r.fulfill({status:404});
  if(role!=='owner')return r.fulfill({status:403});
  if(method==='POST'){const data=decodePartPhoto(req.postDataJSON().data);pictures.set(id,data);writes.push([method,id]);return r.fulfill({json:{ok:true}});}
  if(method==='DELETE'){pictures.delete(id);writes.push([method,id]);return r.fulfill({json:{ok:true}});}
  return r.fulfill({status:405});
 });
 await p.goto(base);await p.getByRole('button',{name:'料號庫',exact:true}).click();
 await p.locator('#parts [data-part-id="sample-a"]').waitFor();return p;
}
const row=(p,id='sample-a')=>p.locator('#parts [data-part-id="'+id+'"]');
const dialog=p=>p.locator('#part-photo-dialog');
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const photoResponse=(p,id,method)=>p.waitForResponse(r=>new URL(r.url()).pathname==='/api/part-photo/'+id&&r.request().method()===method);
async function uniformFrames(p){
 const out=[];
 for(const id of ['sample-a','sample-b']){
  const thumb=row(p,id).locator('.part-photo-thumb');await thumb.waitFor();
  const b=await thumb.boundingBox();assert.deepEqual([b.width,b.height],[48,48]);
  const img=thumb.locator('img');await img.scrollIntoViewIfNeeded();
  out.push(await img.evaluate(async i=>{await i.decode();return [getComputedStyle(i).objectFit,i.naturalWidth/i.naturalHeight];}));
 }
 assert.deepEqual(out.map(x=>x[0]),['contain','contain']);
 assert.ok(out[0][1]>1&&out[1][1]<1,'landscape and portrait stay distinct, not cropped into square bitmaps');
 assert.equal(await row(p,'sample-c').locator('.part-photo-thumb').count(),0);
}

async function image(p,color,width=1200,height=800){
 const id=await dialog(p).getAttribute('data-part-id');assert.ok(id,'photo dialog must bind the selected catalog ID');
 const bytes=await p.evaluate(({color,width,height})=>{
  const c=document.createElement('canvas');c.width=width;c.height=height;const ctx=c.getContext('2d');ctx.fillStyle=color;ctx.fillRect(0,0,width,height);
  return c.toDataURL('image/png').split(',')[1];
 },{color,width,height});
 await p.locator('#part-photo-file').setInputFiles({name:'synthetic.png',mimeType:'image/png',buffer:Buffer.from(bytes,'base64')});
 const done=photoResponse(p,id,'POST');
 await p.getByRole('button',{name:'儲存圖片',exact:true}).click();
 const response=await done;assert.equal(response.status(),200,'Selected part image upload expected HTTP 200, actual HTTP '+response.status());
 await dialog(p).waitFor({state:'hidden'});
 await p.getByText('已儲存圖片。',{exact:true}).waitFor();
}
try{
 browser=await webkit.launch();
 const phone=await client(browser,'owner',{viewport:{width:375,height:812},isMobile:true,hasTouch:true});
 const cols=await phone.locator('#parts [data-column-head]').evaluateAll(es=>es.map(e=>e.dataset.columnHead));
 assert.equal(await row(phone).locator('.part-photo-thumb').count(),0);
 await row(phone).getByRole('button',{name:'加圖片',exact:true}).tap();await image(phone,'red');
 await row(phone,'sample-b').getByRole('button',{name:'加圖片',exact:true}).tap();await image(phone,'green',540,1200);
 await uniformFrames(phone);
 await row(phone).locator('.part-photo-thumb').tap();await dialog(phone).waitFor();
 await phone.locator('#part-photo-image').evaluate(img=>img.decode());
 assert.equal(await phone.locator('#part-photo-image').evaluate(img=>Math.max(img.naturalWidth,img.naturalHeight)),1024);
 await phone.getByRole('button',{name:'關閉圖片'}).tap();await dialog(phone).waitFor({state:'hidden'});
 await phone.getByRole('button',{name:'訂單追蹤',exact:true}).tap();
 await phone.locator('#orders .part-photo-thumb[data-photo-view="sample-a"]').first().waitFor();
 other=await chromium.launch();
 const desktop=await client(other,'member',{viewport:{width:1200,height:800}});
 await uniformFrames(desktop);assert.equal(await row(desktop).locator('[data-photo-edit]').count(),0);
 await row(desktop).locator('.part-photo-thumb').click();const expanded=desktop.locator('#part-photo-image');
 await expanded.evaluate(img=>img.decode());
 const aspect=await expanded.evaluate(i=>[i.clientWidth/i.clientHeight,i.naturalWidth/i.naturalHeight]);
 assert.ok(Math.abs(aspect[0]-aspect[1])<0.02);await expanded.click();assert.equal(await dialog(desktop).isVisible(),true);
 await desktop.keyboard.press('Escape');await dialog(desktop).waitFor({state:'hidden'});
 await row(desktop).locator('.part-photo-thumb').click();await desktop.mouse.click(1,1);await dialog(desktop).waitFor({state:'hidden'});
 await phone.getByRole('button',{name:'料號庫',exact:true}).tap();await row(phone).getByRole('button',{name:'更換圖片',exact:true}).tap();
 const old=digest(pictures.get('sample-a'));await image(phone,'blue');
 assert.notEqual(digest(pictures.get('sample-a')),old,'replacement must change the exact catalog image bytes after its own POST');
 await row(phone).locator('.part-photo-thumb').tap();
 const blue=await phone.locator('#part-photo-image').evaluate(async img=>{
  await img.decode();const c=document.createElement('canvas');c.width=c.height=1;const ctx=c.getContext('2d');
  ctx.drawImage(img,0,0,1,1);const [r,g,b]=ctx.getImageData(0,0,1,1).data;return b>r+100&&b>g+100;
 });
 assert.equal(blue,true,'replacement preview must display the newly selected blue fixture');
 await phone.getByRole('button',{name:'關閉圖片'}).tap();await dialog(phone).waitFor({state:'hidden'});
 assert.deepEqual(await phone.locator('#parts [data-column-head]').evaluateAll(es=>es.map(e=>e.dataset.columnHead)),cols);
 await row(phone).getByRole('button',{name:'更換圖片',exact:true}).tap();phone.once('dialog',d=>d.accept());
 const removed=photoResponse(phone,'sample-a','DELETE');
 await phone.getByRole('button',{name:'移除圖片',exact:true}).tap();assert.equal((await removed).status(),200);
 await dialog(phone).waitFor({state:'hidden'});await phone.getByText('已移除圖片。',{exact:true}).waitFor();
 assert.equal(await row(phone).locator('.part-photo-thumb').count(),0);
 await desktop.reload();await desktop.getByRole('button',{name:'料號庫',exact:true}).click();await row(desktop).waitFor();
 assert.equal(await row(desktop).locator('.part-photo-thumb').count(),0);
 assert.deepEqual(writes,[['POST','sample-a'],['POST','sample-b'],['POST','sample-a'],['DELETE','sample-a']]);
 assert.deepEqual(await(await fetch(base+'/api/state')).json(),initial);
 assert.deepEqual(phone.fixtureErrors,[]);assert.deepEqual(desktop.fixtureErrors,[]);
 console.log('Photo controls: WebKit phone + Chromium desktop, absent/linked/replace/remove, owner/member, actual compressed JPEG, preview close, columns and ledger unchanged.');
}finally{await browser?.close();await other?.close();await new Promise(r=>server.close(r));}
