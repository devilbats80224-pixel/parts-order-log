import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {app} from '../server.mjs';
const dir=process.env.PARTS_CATALOG_CAPTURE_DIR;if(!dir)throw Error('isolated output required');await mkdir(dir,{recursive:true});
const H=b=>createHash('sha256').update(b).digest('hex'),captures=[];
const source=Object.fromEntries(await Promise.all(['index.html','app.mjs','model.mjs','style.css'].map(async f=>[f,H(await readFile('public/'+f))])));
for(const mobile of [false,true]){
 const mode=mobile?'mobile':'desktop',server=app(':memory:');
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const base='http://127.0.0.1:'+server.address().port;let browser,context;
 try{
  browser=await (mobile?webkit:chromium).launch();
  context=await browser.newContext({...mobile?devices['iPhone 13']:{viewport:{width:1280,height:900}},deviceScaleFactor:1,serviceWorkers:'block'});
  const p=await context.newPage();let outward=0;const errors=[];p.on('pageerror',e=>errors.push(e.name));
  await context.route(/^https?:/u,r=>{if(r.request().url().startsWith(base+'/'))return r.continue();outward++;return r.abort();});
  const post=async data=>{const r=await p.request.post(base+'/api/state',{data});assert.equal(r.status(),200);return r.json();};
  const read=async()=>{const r=await p.request.get(base+'/api/state');assert.equal(r.status(),200);return r.json();};
  const made=await post({type:'create',rows:[{partId:'sample-a',qty:1}]});
  const snapshot=await post({type:'row-remove',scope:'parts',id:'sample-a',baseRevision:made.revision});
  await p.goto(base);await p.locator('[data-tab="parts"]').click();await p.getByRole('button',{name:'已刪除料件'}).click();
  const holder=p.locator('#parts-controls'),restore=holder.getByRole('button',{name:/還原列：/}),purge=holder.getByRole('button',{name:'永久刪除'});
  await restore.waitFor();await purge.scrollIntoViewIfNeeded();const controls=[];
  for(const [target,role] of [[restore,'restore'],[purge,'purge']]){const b=await target.boundingBox(),v=p.viewportSize();assert.ok(b&&b.x>=0&&b.y>=0&&b.x+b.width<=v.width+1&&b.y+b.height<=v.height+1);controls.push({...b,role});}
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  const png=await p.screenshot({scale:'css',animations:'disabled'}),name='catalog-purge-'+mode+'.png';await writeFile(join(dir,name),png,{flag:'wx'});captures.push({name,sha256:H(png),bytes:png.length,dimensions:[png.readUInt32BE(16),png.readUInt32BE(20)],controls});
  let n=0;const cancel=d=>++n===1?d.accept():d.dismiss();p.on('dialog',cancel);await purge.click();p.off('dialog',cancel);assert.equal(n,2);assert.deepEqual(await read(),snapshot);
  const yes=d=>d.accept();p.on('dialog',yes);const r=p.waitForResponse(x=>x.url().endsWith('/api/state')&&x.request().method()==='POST');await purge.click();assert.equal((await r).status(),200);p.off('dialog',yes);
  await holder.getByText('沒有可還原的項目。').waitFor();const final=await read();assert.deepEqual(final.orders,made.orders);assert.equal(final.removedParts.length,0);
  await p.reload();await p.locator('[data-tab="parts"]').click();await p.getByRole('button',{name:'已刪除料件'}).click();await holder.getByText('沒有可還原的項目。').waitFor();
  assert.equal(outward,0);assert.deepEqual(errors,[]);
 }finally{await context?.close();await browser?.close();await new Promise(r=>server.close(r));}
}
await writeFile(join(dir,'capture.json'),JSON.stringify({schema:'parts-catalog-purge-v1',source,commit:process.env.GITHUB_SHA,syntheticOnly:true,productionWrites:false,actualRestoreControl:true,secondConfirmationCancellationPreserved:true,actualMasterPurgeAndReload:true,orderUnchanged:true,captures},null,2)+'\n',{flag:'wx'});
