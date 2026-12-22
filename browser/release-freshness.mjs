import assert from 'node:assert/strict';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {webkit} from 'playwright';
import {app} from '../server.mjs';
import {siteFiles} from '../static-web.mjs';
import {buildWebRelease} from '../scripts/web-release.mjs';
const dist=new URL('../dist/',import.meta.url), source=new URL('../public/',import.meta.url);
const temporary=await mkdtemp(join(tmpdir(),'parts-release-fixture-'));
const fixture=pathToFileURL(temporary+'/');
const files=new Map(await Promise.all(siteFiles.map(async name=>[name,
 await readFile(new URL(name,name==='vendor/fflate.mjs'?dist:source))])));
files.set('style.css',Buffer.concat([files.get('style.css'),Buffer.from('\n/* previous browser fixture */\n')]));
const earlier=await buildWebRelease(files,fixture);
const current=JSON.parse(await readFile(new URL('_release.json',dist),'utf8')).version;
assert.notEqual(earlier,current);
let active=fixture;
const server=app(':memory:',{siteRoot:()=>active});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+server.address().port;
const editFixture=async patch=>{
 const before=await(await fetch(base+'/api/state')).json();
 const response=await fetch(base+'/api/state',{method:'POST',headers:{'content-type':'application/json'},
  body:JSON.stringify({...patch,baseRevision:before.revision})});
 assert.ok(response.ok,'synthetic release setup must not access real records');
 return response.json();
};
let browser;
try{
 const model=(await editFixture({type:'catalog-class',op:'create',kind:'model',label:'Synthetic model'})).catalogClasses.at(-1);
 const first=(await editFixture({type:'catalog-class',op:'create',kind:'machine',label:'P8-A',parentId:model.id})).catalogClasses.at(-1);
 const second=(await editFixture({type:'catalog-class',op:'create',kind:'machine',label:'P8-B',parentId:model.id})).catalogClasses.at(-1);
 await editFixture({type:'catalog-links',id:'sample-a',mode:'add',classIds:[first.id,second.id]});
 const headers=await fetch(base+'/_release.json');
 assert.equal(headers.headers.get('cache-control'),'no-store');
 assert.deepEqual(await headers.json(),{version:earlier});
 const asset=await fetch(base+'/_build/'+earlier+'/app.mjs');
 assert.equal(asset.headers.get('cache-control'),'public, max-age=31536000, immutable');
 assert.equal((await fetch(base+'/_build/'+earlier+'/app.mjs',{headers:{'if-none-match':asset.headers.get('etag')}})).status,304);
 assert.equal((await fetch(base+'/')).headers.get('cache-control'),'no-store');
 browser=await webkit.launch();
 const ctx=await browser.newContext({viewport:{width:375,height:812},isMobile:true,hasTouch:true});
 await ctx.addCookies([{name:'release-fixture-session',value:'stay',url:base}]);
 const authenticated=async p=>{
  p.setDefaultTimeout(8000);
  await p.goto(base);
  await p.getByRole('button',{name:'料號庫',exact:true}).waitFor();
 };
 const editing=await ctx.newPage(), idle=await ctx.newPage(), card=await ctx.newPage();
 await Promise.all([authenticated(editing),authenticated(idle),authenticated(card)]);
 await card.getByRole('button',{name:'＋ 新增訂單',exact:true}).tap();
 const cardDraft=card.locator('#orders-draft textarea[name=batchNote]');
 await cardDraft.fill('未送出的訂單備註');
 const machine=p=>p.locator('#parts [data-part-id="sample-a"]').getByRole('button',{name:'編輯 機台',exact:true});
 assert.equal(await editing.locator('html').getAttribute('data-web-release'),earlier);
 const src='未儲存的本機草稿';
 await editing.evaluate(()=>localStorage.setItem('existing-local-setting','retain'));
 await editing.getByRole('button',{name:'料號庫',exact:true}).tap();
 await machine(editing).tap();
 const box=editing.getByRole('textbox',{name:'機台清單',exact:true});
 assert.equal(await box.inputValue(),'P8-A、P8-B');
 await box.fill(src);
 const before=await(await fetch(base+'/api/state')).json();
 active=dist;
 // Existing iPhone WebKit document resumes with its old module objects.
 await editing.evaluate(()=>dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));
 await editing.getByText('網頁有新版。這個分頁的草稿會保留；請用新版分頁繼續，不要把這個分頁關掉。',{exact:true}).waitFor();
 assert.equal(await editing.getByRole('button',{name:'重新載入新版',exact:true}).count(),0);
 assert.equal(await box.inputValue(),src);
 await card.evaluate(()=>dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));
 await card.getByRole('link',{name:'在新分頁開新版',exact:true}).waitFor();
 assert.equal(await card.getByRole('button',{name:'重新載入新版',exact:true}).count(),0);
 assert.equal(await cardDraft.inputValue(),'未送出的訂單備註');
 await editing.locator('.machine-cell-form').getByRole('button',{name:'儲存',exact:true}).tap();
 assert.deepEqual(await(await fetch(base+'/api/state')).json(),before);
 assert.equal(await box.inputValue(),src);
 assert.equal(await editing.locator('html').getAttribute('data-web-release'),earlier);
 const opened=ctx.waitForEvent('page');
 await editing.getByRole('link',{name:'在新分頁開新版',exact:true}).tap();
 const fresh=await opened;
 await fresh.getByRole('button',{name:'料號庫',exact:true}).waitFor();
 assert.equal(await fresh.locator('html').getAttribute('data-web-release'),current);
 assert.match(new URL(fresh.url()).search,/^\?v=[0-9a-f]{64}$/);
 assert.equal(await fresh.evaluate(()=>localStorage.getItem('existing-local-setting')),'retain');
 assert.equal((await ctx.cookies(base)).find(c=>c.name==='release-fixture-session').value,'stay');
 await fresh.getByRole('button',{name:'料號庫',exact:true}).tap();
 await machine(fresh).tap();
 assert.equal(await fresh.getByRole('textbox',{name:'機台清單',exact:true}).inputValue(),'P8-A、P8-B');
 await idle.bringToFront();
 await idle.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
 await idle.getByRole('button',{name:'重新載入新版',exact:true}).waitFor();
 await idle.getByRole('button',{name:'重新載入新版',exact:true}).tap();
 await idle.getByText('網頁版本 '+current.slice(0,10),{exact:true}).waitFor();
 assert.equal(await idle.locator('html').getAttribute('data-web-release'),current);
 // The stable unversioned direct asset roots and older bookmarked entry stay reachable.
 for(const path of ['/index.html','/app.mjs','/model.mjs','/style.css'])assert.equal((await fetch(base+path)).status,200);
 if(process.env.PARTS_VERIFY_LEGACY_RELEASE_ROOT){
  active=pathToFileURL(process.env.PARTS_VERIFY_LEGACY_RELEASE_ROOT+'/');
  const existing=await ctx.newPage();
  await authenticated(existing);
  assert.equal(await existing.locator('html').getAttribute('data-web-release'),null);
  assert.equal(await existing.locator('script[type=module]').getAttribute('src'),'/app.mjs');
  active=dist;
  await existing.goto(base+'/?v='+current);
  await existing.getByText('網頁版本 '+current.slice(0,10),{exact:true}).waitFor();
  assert.ok((await existing.locator('script[type=module]').getAttribute('src')).includes('/_build/'+current+'/'));
  assert.equal((await ctx.cookies(base)).find(c=>c.name==='release-fixture-session').value,'stay');
  console.log('Prior exact unversioned #18 document migrated to content-pinned entry on new navigation.');
 }
 console.log('WebKit release: real versioned HTTP resources, old active tab pageshow/visibility, draft and session preservation, and explicit safe reload independently verified.');
}catch(e){console.error('release freshness browser failed: '+e.message);process.exitCode=1;}
finally{await browser?.close();await new Promise(r=>server.close(r));await rm(temporary,{recursive:true,force:true});}
