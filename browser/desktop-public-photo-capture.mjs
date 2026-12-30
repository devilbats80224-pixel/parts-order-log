/* Isolated CI Postgres, actual current browser/upload API. No user data or credentials. */
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createHash,randomBytes} from 'node:crypto';
import {createServer} from 'node:http';
import {join} from 'node:path';
import pg from 'pg';
import {chromium} from 'playwright';
import {connect,store} from '../hosted/store.mjs';
import {handler} from '../hosted/handler.mjs';
import {sendWebAsset} from '../static-web.mjs';
const H=b=>createHash('sha256').update(b).digest('hex'),out=process.env.PARTS_PUBLIC_CAPTURE_DIR,fixture=new URL(process.env.PARTS_TEST_ADMIN_URL);
assert.ok(out&&fixture.hostname==='127.0.0.1'&&fixture.username==='postgres'&&fixture.pathname==='/parts_ci');
await mkdir(out,{recursive:true});
const origin='https://parts-test.invalid',owner=randomBytes(32).toString('base64url'),hash=H(owner),admin=new pg.Pool({connectionString:fixture.href});
const imageURL='https://www.foamtecintlwcc.com/wp-content/uploads/2023/10/HT5790S-25.jpg',publicImageSHA='003ff4b8c6919aa10442606d66acd4887296b31e5b72b00eabc173d6922b6ced';
const original=await readFile(process.env.PARTS_PUBLIC_PHOTO_PATH);assert.equal(H(original),publicImageSHA);
let pool,server,browser,ctx,base,phase='fixture boot';const captures=[],checks={},source={};
for(const name of ['public/index.html','public/app.mjs','public/model.mjs','public/style.css'])source[name]=H(await readFile(name));
try{
 assert.deepEqual((await admin.query("select current_database() AS db, to_regnamespace('parts_orders') AS app")).rows,[{db:'parts_ci',app:null}]);
 await admin.query("CREATE ROLE parts_orders_runtime LOGIN PASSWORD 'ci-runtime-only'; CREATE ROLE fixture_anon NOLOGIN");
 await admin.query(await readFile(new URL('../db/parts-orders-private.sql',import.meta.url),'utf8'));
 await admin.query(await readFile(new URL('../db/parts-orders-part-photos.sql',import.meta.url),'utf8'));
 const rt=new URL(fixture);rt.username='parts_orders_runtime';rt.password='ci-runtime-only';pool=connect(rt.href,false);const api=handler(store(pool,hash),origin,hash);
 const req=(name,b,c='')=>api(new Request(origin+'/api/gateway?__r='+name,b===undefined?{headers:{cookie:c}}:{method:'POST',headers:{origin,cookie:c,'content-type':'application/json'},body:JSON.stringify(b)}));
 const auth=await req('enter',{mode:'owner',code:owner});assert.equal(auth.status,200);
 const cookie=auth.headers.get('set-cookie').split(';')[0];
 phase='create isolated public manufacturer part';const add=await req('state',{type:'part',machine:'操作分類A',machineModel:'AMAT Endura',name:'MiraWIPES 高纖無塵布',vendor:'HT5790S-25',internal:'',price:'0'},cookie);assert.equal(add.status,200);const part=(await add.json()).parts.find(x=>x.vendor==='HT5790S-25');assert.ok(part);
 assert.equal((await req('part-photo/'+part.id)).status,401);checks.anonymousDenied=true;
 server=createServer(async(q,s)=>{const path=new URL(q.url,'http://localhost').pathname;try{if(path.startsWith('/api/')){const headers=new Headers(q.headers);if(headers.get('origin')===base)headers.set('origin',origin);const r=await api(new Request(origin+'/api/gateway?__r='+encodeURIComponent(path.slice(5)),{method:q.method,headers,body:q.method==='POST'?q:undefined,duplex:'half'}));s.writeHead(r.status,Object.fromEntries(r.headers));s.end(Buffer.from(await r.arrayBuffer()));return;}if(!await sendWebAsset(q,s,path)){s.writeHead(404);s.end();}}catch{if(!s.headersSent)s.writeHead(500);s.end();}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));base='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch();ctx=await browser.newContext({viewport:{width:1440,height:920},deviceScaleFactor:1,serviceWorkers:'block'});let outward=0;await ctx.route('**/*',r=>{if(new URL(r.request().url()).origin===base)return r.continue();outward++;return r.abort();});const p=await ctx.newPage();const errors=[];p.on('pageerror',e=>errors.push(e.name));
 async function shot(name,targets){const controls=[];for(const [text,l] of targets){await l.waitFor({state:'visible'});await l.scrollIntoViewIfNeeded();const b=await l.boundingBox();assert.ok(b&&b.x>=0&&b.y>=0&&b.x+b.width<=1440.5&&b.y+b.height<=920.5);controls.push({text,x:b.x,y:b.y,width:b.width,height:b.height});}const png=await p.screenshot({scale:'css',animations:'disabled'});await writeFile(join(out,name+'.png'),png,{flag:'wx'});captures.push({name:name+'.png',mode:'desktop',sha256:H(png),bytes:png.length,dimensions:[1440,920],controls});}
 phase='actual owner login';await p.goto(base);await p.getByLabel('管理者通行碼').fill(owner);await p.getByRole('button',{name:'管理者進入'}).click();await p.getByRole('button',{name:'料號庫',exact:true}).click();
 const row=p.locator('#parts [data-part-id="'+part.id+'"]');await row.waitFor();const btn=row.getByRole('button',{name:'加圖片',exact:true});await shot('public-photo-entry-desktop',[['為正確料件新增圖片',btn]]);await btn.click();
 phase='actual photo file selection and save';const dlg=p.locator('#part-photo-dialog');assert.equal(await dlg.getAttribute('data-part-id'),part.id);await dlg.locator('#part-photo-file').setInputFiles({name:'HT5790S-25.jpg',mimeType:'image/jpeg',buffer:original});const save=dlg.getByRole('button',{name:'儲存圖片',exact:true});await shot('public-photo-select-desktop',[['選取正確料件實物照片',dlg.locator('#part-photo-file')],['儲存此料號圖片',save]]);
 const response=p.waitForResponse(r=>new URL(r.url()).pathname==='/api/part-photo/'+part.id&&r.request().method()==='POST');await save.click();assert.equal((await response).status(),200);await dlg.waitFor({state:'hidden'});await p.getByText('已儲存圖片。',{exact:true}).waitFor();checks.actualOwnerUpload=true;
 phase='actual persisted photo';const thumb=row.locator('.part-photo-thumb');await thumb.locator('img').evaluate(i=>i.decode());assert.deepEqual(await (await req('part-photo',undefined,cookie)).json(),{partIds:[part.id]});const stored=await req('part-photo/'+part.id,undefined,cookie);assert.equal(stored.status,200);checks.actualPhotoPersistence=true;await shot('public-photo-saved-desktop',[['同一料件已顯示縮圖，可點開',thumb]]);
 await thumb.click();const expanded=dlg.locator('#part-photo-image');await expanded.evaluate(i=>i.decode());await shot('public-photo-expanded-desktop',[['確認料件實物照片',expanded]]);assert.ok(await dlg.isVisible());await p.keyboard.press('Escape');await dlg.waitFor({state:'hidden'});checks.actualOpenAndDismiss=true;assert.equal(outward,0);assert.deepEqual(errors,[]);
 await writeFile(join(out,'receipt.json'),JSON.stringify({schema:'actual-public-part-hosted-photo-v1',actualPostgres:true,productionWrites:false,source,publicProductURL:'https://www.foamtecintlwcc.com/product/ht5790s-25/',publicImageURL:imageURL,publicImageSHA,storedSHA:H(Buffer.from(await stored.arrayBuffer())),checks,captures,outward},null,2)+'\n');
}catch(e){console.error('Actual photo fixture failed at '+phase+': '+e.name+' '+e.message);process.exitCode=1;}finally{await ctx?.close();await browser?.close();if(server)await new Promise(r=>server.close(r));await pool?.end();await admin.end();}
