import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash,randomBytes} from 'node:crypto';
import {createServer} from 'node:http';
import pg from 'pg';
import {chromium} from 'playwright';
import {connect,store} from '../hosted/store.mjs';
import {handler} from '../hosted/handler.mjs';
import {workbookFixture} from '../browser/material-fixture.mjs';
import {layout,orderBatches,visibleLayout} from '../public/model.mjs';
const origin='https://parts-test.invalid';
const own=randomBytes(32).toString('base64url'), hash=createHash('sha256').update(own).digest('hex');
const fixture=process.env.PARTS_TEST_ADMIN_URL;
if(!fixture)throw Error('Set PARTS_TEST_ADMIN_URL to throwaway loopback Postgres.');
const url=new URL(fixture);
if(url.hostname!=='127.0.0.1'||url.username!=='postgres'||url.pathname!=='/parts_ci')throw Error('Refusing non-fixture database.');
const admin=new pg.Pool({connectionString:fixture});
let pool,server,browser;
const config=JSON.parse(await readFile(new URL('../vercel.json',import.meta.url),'utf8'));
const assets={'/':'index.html','/app.mjs':'app.mjs','/model.mjs':'model.mjs','/sharing.mjs':'sharing.mjs','/style.css':'style.css'};
for(const x of ['material-import.mjs','material-ui.mjs','xlsx-reader.mjs','vendor/fflate.mjs'])assets['/'+x]=x;
const run=async()=>{
 assert.equal(config.outputDirectory,'public');assert.equal(config.buildCommand,'npm run build');
 for(const path of Object.values(assets))assert.ok((await readFile(new URL('../'+config.outputDirectory+'/'+path,import.meta.url))).byteLength);
 assert.deepEqual(config.rewrites,['access','state','enter','logout','invite','invites','revoke'].map(name=>({source:'/api/'+name,destination:'/api/gateway?__r='+name})));
 const boot=await admin.query("select current_database() AS db, to_regnamespace('parts_orders') AS app");
 assert.deepEqual(boot.rows,[{db:'parts_ci',app:null}]);
 await admin.query("CREATE ROLE parts_orders_runtime LOGIN PASSWORD 'ci-runtime-only'; CREATE ROLE fixture_anon NOLOGIN");
 await admin.query(await readFile(new URL('../db/parts-orders-private.sql',import.meta.url),'utf8'));
 const privileges=(await admin.query(`select has_schema_privilege('fixture_anon','parts_orders','usage') AS anon,
  has_table_privilege('parts_orders_runtime','parts_orders.ledger','delete') AS deletes,
  has_table_privilege('parts_orders_runtime','parts_orders.ledger','update') AS writes,
  (select relrowsecurity from pg_class where oid='parts_orders.ledger'::regclass) AS rls`)).rows[0];
 assert.deepEqual(privileges,{anon:false,deletes:false,writes:true,rls:true});
 const rt=new URL(fixture);rt.username='parts_orders_runtime';rt.password='ci-runtime-only';
 assert.throws(()=>connect(fixture,false),/ROLE_REQUIRED/);
 pool=connect(rt.href,false);const api=handler(store(pool,hash),origin,hash);
 const req=(p,b,c='',o=origin)=>api(new Request(origin+'/api/gateway?__r='+p,b===undefined?{headers:{cookie:c}}:{method:'POST',headers:{origin:o,cookie:c,'content-type':'application/json'},body:JSON.stringify(b)}));
 assert.equal((await req('state')).status,401);
 assert.equal((await req('state',{type:'field',label:'Fail'})).status,401);
 assert.equal((await req('enter',{mode:'owner',code:own},'','https://evil.invalid')).status,403);
 assert.equal((await req('enter',{mode:'owner',code:randomBytes(32).toString('base64url')})).status,401);
 const res=await req('enter',{mode:'owner',code:own});
 assert.equal(res.status,200);assert.match(res.headers.get('set-cookie'),/^__Host-parts_session=.+; Path=\/; HttpOnly; Secure; SameSite=Strict/);
 const owner=res.headers.get('set-cookie').split(';')[0];
 const i=await req('invite',{label:'測試值班'},owner),invite=new URL((await i.json()).url).hash.slice(8);
 assert.equal(i.status,201);assert.equal(invite.length,43);
 const attempts=await Promise.all([req('enter',{mode:'invite',code:invite}),req('enter',{mode:'invite',code:invite})]);
 assert.deepEqual(attempts.map(x=>x.status).sort(),[200,401]);
 const member=attempts.find(x=>x.status===200).headers.get('set-cookie').split(';')[0];
 assert.equal((await req('invite',{label:'不得建立'},member)).status,403);
 assert.equal((await req('invites',undefined,member)).status,403);
 assert.equal((await req('state',{type:'field',label:'不得新增共用欄位'},member)).status,403);
 assert.equal((await req('state',{type:'field',label:'欄位 A'},owner)).status,200);
 const fld=await req('state',{type:'field',label:'欄位 B'},owner);
 assert.equal(fld.status,200);
 const expected=(await fld.json()).fields.map(f=>f.id), reorder={type:'field-order',expected,order:[...expected].reverse()};
 assert.equal((await req('state',reorder,member)).status,403);
 const arranged=await req('state',reorder,owner);
 assert.equal(arranged.status,200);const arrangedState=await arranged.json();assert.deepEqual(arrangedState.fields.map(f=>f.id),reorder.order);
 const persistedLayout=layout(arrangedState);
 const newLayout=[...persistedLayout].reverse().map(x=>x.id==='vendor'?{...x,label:'私有料號別名'}:x);
 const change={type:'column-layout',expected:persistedLayout,columns:newLayout};
 assert.equal((await req('state',change,member)).status,403);
 assert.equal((await req('state',change,owner)).status,200);
 assert.deepEqual(layout(await (await req('state',undefined,member)).json()),newLayout);
 assert.equal((await req('state',{type:'field',scope:'parts',label:'架位'},member)).status,403);
 const partFields=await req('state',{type:'field',scope:'parts',label:'架位'},owner);
 assert.equal(partFields.status,200);
 const preCatalog=layout(await partFields.json(),'parts');
 const catalogChange={type:'column-layout',scope:'parts',expected:preCatalog,columns:[...preCatalog].reverse()};
 assert.equal((await req('state',catalogChange,member)).status,403);
 assert.equal((await req('state',catalogChange,owner)).status,200);
 const scopes=await (await req('state',undefined,member)).json();
 assert.deepEqual(layout(scopes),newLayout);assert.deepEqual(layout(scopes,'parts'),catalogChange.columns);

 const create=await req('state',{type:'part',machine:'DEMO',name:'合成測試耗材',vendor:'DEMO-PRIVATE-A',internal:'DEMO-PRIVATE-B',price:'50.25'},member);
 assert.equal(create.status,200);const part=(await create.json()).parts[0];
 const order=(await (await req('state',{type:'create',rows:[{partId:part.id,qty:3}]},member)).json()).orders[0];
 assert.equal(order.totalCents,15075);
 const addedOffer=await req('state',{type:'part',machine:'ALT-PG',name:'合成第二供應料件',vendor:'DEMO-PRIVATE-ALT',internal:part.internal,price:'17.20'},member);
 assert.equal(addedOffer.status,200);
 const alt=(await addedOffer.json()).parts.find(p=>p.vendor==='DEMO-PRIVATE-ALT');
 assert.equal((await req('state',{type:'part',machine:'FAIL',name:'重複廠商代碼',vendor:'DEMO-PRIVATE-ALT',internal:'UNRELATED',price:'17.20'},member)).status,422);
 assert.equal((await req('state',{type:'create',rows:[{partId:alt.id,qty:4,key:'NOT-MATCHED'}]},member)).status,422);
 const choice=await req('state',{type:'create',rows:[{partId:alt.id,qty:4,key:part.internal,offerRevision:alt}]},member);
 assert.equal(choice.status,200);
 const altOrder=(await choice.json()).orders[0];assert.equal(altOrder.vendor,'DEMO-PRIVATE-ALT');assert.equal(altOrder.machine,'ALT-PG');assert.equal(altOrder.totalCents,6880);
 const edits=await Promise.all([req('state',{...order,type:'edit',po:'PO-CONCURRENT-A'},owner),req('state',{...order,type:'edit',po:'PO-CONCURRENT-B'},member)]);
 assert.deepEqual(edits.map(x=>x.status).sort(),[200,409]);
 const edited=(await (await req('state',undefined,owner)).json()).orders.find(o=>o.id===order.id);
 const imported={type:'material-import',batchId:edited.batchId,rows:[{id:edited.id,version:edited.version,part:'DEMO-PRIVATE-A',updates:{mr:'MR-SYNTHETIC'}}]};
 assert.equal((await req('state',imported)).status,401);
 const wrong={...imported,batchId:altOrder.batchId};
 assert.equal((await req('state',wrong,member)).status,422);
 assert.equal((await (await req('state',undefined,member)).json()).orders.find(o=>o.id===order.id).mr,'');

 const applied=await req('state',imported,member);
 assert.equal(applied.status,200);assert.equal((await applied.json()).orders.find(o=>o.id===order.id).mr,'MR-SYNTHETIC');
 assert.equal((await req('state',imported,member)).status,409);
 // 5+3 real API rows, exact server totals, editing and owner-only reversible structure.
 const getState=async c=>(await (await req('state',undefined,c)).json());
 const write=async(a,c=owner)=>{
  const r=await req('state',a,c);assert.equal(r.status,200,JSON.stringify(await r.clone().json()));return r.json();
 };
 const a1=await write({type:'create',rows:[1,2,3,4,5].map(qty=>({partId:part.id,qty}))},member);
 const b1=await write({type:'create',rows:[1,2,3].map(qty=>({partId:alt.id,qty}))},member);
 const A=a1.orders[0],B=b1.orders[0], sum=(v,g)=>orderBatches(v).find(x=>x.id===g);
 assert.notEqual(A.batchId,B.batchId);
 assert.deepEqual([sum(b1,A.batchId).rows.length,sum(b1,A.batchId).totalCents,sum(b1,B.batchId).rows.length,sum(b1,B.batchId).totalCents],[5,75375,3,10320]);
 const narrow={type:'edit-row',id:A.id,version:A.version,patch:{qty:'10',price:'51.00',mr:'MR-NARROW'}};
 const after=await write(narrow,member);
 assert.equal((await req('state',narrow,member)).status,409);
 assert.equal(sum(after,A.batchId).totalCents,101250);assert.equal(sum(after,B.batchId).totalCents,10320);
 const current=after.orders.find(o=>o.id===A.id);
 assert.equal(current.vendor,A.vendor);assert.equal(current.partId,A.partId);assert.equal(current.totalCents,51000);
 const fieldId=after.fields[0].id;
 const withCustom=await write({type:'edit-row',id:A.id,version:current.version,patch:{custom:{[fieldId]:'不在回收員工清單'}}},member);
 const matching=withCustom.orders.find(o=>o.id===A.id);
 const retireRow={type:'row-remove',scope:'orders',id:A.id,version:matching.version};
 const retireField={type:'field-remove',scope:'orders',id:fieldId,baseRevision:withCustom.revision};
 const hideColumn={type:'column-visibility',scope:'orders',id:'vendor',hidden:true,baseRevision:withCustom.revision};
 for(const action of [retireRow,retireField,hideColumn,{type:'row-restore',scope:'orders',id:'missing'}, {type:'field-restore',scope:'orders',id:fieldId}]){
  assert.equal((await req('state',action)).status,401);assert.equal((await req('state',action,member)).status,403);
 }
 const fieldHidden=await write(retireField);
 const m=await getState(member);assert.equal(Object.hasOwn(m,'removedFields'),false);
 assert.equal(Object.hasOwn(m.orders.find(o=>o.id===A.id).custom,fieldId),false);
 assert.equal(fieldHidden.orders.find(o=>o.id===A.id).custom[fieldId],'不在回收員工清單');
 const h=await write({...hideColumn,baseRevision:fieldHidden.revision});
 assert.equal(layout(h).some(x=>x.id==='vendor'),true);assert.equal(visibleLayout(h).some(x=>x.id==='vendor'),false);
 const removed=await write(retireRow);
 assert.equal(sum(removed,A.batchId).totalCents,50250);assert.equal(sum(removed,B.batchId).totalCents,10320);
 assert.equal(Object.hasOwn(await getState(member),'removedOrders'),false);
 const tomb=removed.removedOrders[0].record;
 assert.equal(tomb.id,A.id);assert.equal(tomb.totalCents,51000);
 assert.equal((await req('state',{type:'row-restore',scope:'orders',id:A.id,version:matching.version},owner)).status,409);
 const restored=await write({type:'row-restore',scope:'orders',id:A.id,version:tomb.version});
 assert.equal(sum(restored,A.batchId).totalCents,101250);
 const back=await write({type:'field-restore',scope:'orders',id:fieldId,baseRevision:restored.revision});
 assert.equal(back.orders.find(o=>o.id===A.id).custom[fieldId],'不在回收員工清單');
 const unhidden=await write({...hideColumn,hidden:false,baseRevision:back.revision});
 const changedPart=await write({type:'edit-catalog-row',id:part.id,baseRevision:unhidden.revision,patch:{price:'99.10'}},member);
 assert.equal(changedPart.parts.find(p=>p.id===part.id).cents,9910);
 assert.equal(changedPart.orders.find(o=>o.id===A.id).unitCents,5100);
 const archivePart={type:'row-remove',scope:'parts',id:part.id,baseRevision:changedPart.revision};
 assert.equal((await req('state',archivePart,member)).status,403);
 const removedPart=await write(archivePart);assert.equal(removedPart.parts.some(p=>p.id===part.id),false);
 const backPart=await write({type:'row-restore',scope:'parts',id:part.id,baseRevision:removedPart.revision});
 assert.equal(backPart.orders.find(o=>o.id===A.id).partId,part.id);
 const record=(await (await req('invites',undefined,owner)).json()).invites[0];
 assert.equal((await req('revoke',{id:record.id},owner)).status,200);
 assert.equal((await req('state',undefined,member)).status,401);
 assert.equal((await req('state',{type:'field',label:'F'},member)).status,401);
 assert.equal((await req('state',imported,member)).status,401);
 assert.equal((await req('state',undefined,owner)).status,200);
 const gates=await admin.query('select count(*) AS raw from parts_orders.invites where digest=$1',[invite]);
 assert.equal(gates.rows[0].raw,'0');
 // Real touch-size UI backed by the same Postgres. Loopback relay substitutes the
 // fixture HTTPS origin only for exact same-origin loopback requests.
 server=createServer(async(q,s)=>{
  const path=new URL(q.url,'http://localhost').pathname;
  try{
   if(path.startsWith('/api/')){
    const headers=new Headers(q.headers);if(headers.get('origin')===base)headers.set('origin',origin);
    const r=await api(new Request(origin+'/api/gateway?__r='+encodeURIComponent(path.slice(5)),{method:q.method,headers,body:q.method==='POST'?q:undefined,duplex:'half'}));
    s.writeHead(r.status,Object.fromEntries(r.headers));s.end(Buffer.from(await r.arrayBuffer()));return;
   }
   if(!assets[path]){s.writeHead(404);s.end();return;}
   const kind=path.endsWith('.mjs')?'text/javascript':path.endsWith('css')?'text/css':'text/html';
   s.writeHead(200,{'content-type':kind+'; charset=utf-8'});s.end(await readFile(new URL('../public/'+assets[path],import.meta.url)));
  }catch{if(!s.headersSent)s.writeHead(500);s.end();}
 });
 let base;
 await new Promise(r=>server.listen(0,'127.0.0.1',r));base='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch(process.env.PARTS_BROWSER_EXECUTABLE?{executablePath:process.env.PARTS_BROWSER_EXECUTABLE}:undefined);
 const profile={viewport:{width:390,height:844},isMobile:true,hasTouch:true};
 const a=await browser.newContext(profile);const p=await a.newPage();await p.goto(base);
 await p.getByText('這是私有工作區。',{exact:false}).waitFor();assert.equal(await p.locator('#orders').textContent(),'');
 await p.getByLabel('管理者通行碼').fill(own);await p.getByRole('button',{name:'管理者進入'}).click();
 await p.getByRole('button',{name:'管理邀請'}).click();
 await p.getByLabel('邀請對象備註').fill('測試同仁');
 await p.getByRole('button',{name:'建立單次邀請'}).click();
 await p.getByRole('button',{name:'複製邀請連結'}).waitFor();
 const link=await p.getByLabel('新邀請連結').inputValue();
 assert.match(link,/^https:\/\/parts-test\.invalid\/#invite=/);
 const bc=await browser.newContext(profile);const bp=await bc.newPage();await bp.goto(base+new URL(link).hash);
 await bp.locator('#orders [data-order-id="'+order.id+'"]').getByText('合成測試耗材',{exact:true}).waitFor();
 assert.equal(new URL(bp.url()).hash,'');
 assert.equal(await bp.getByRole('button',{name:'管理邀請'}).count(),0);
 assert.equal(await bp.getByRole('button',{name:'欄位設定',exact:true}).count(),0);
 const loaded=new Set();
 bp.on('response',r=>{if(r.ok())loaded.add(new URL(r.url()).pathname);});
 await bp.getByRole('button',{name:'匯入領料單 Excel'}).click();
 await bp.getByLabel('選擇 Excel 檔案').setInputFiles({name:'synthetic-material.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:workbookFixture()});
 await bp.getByLabel('工作表').selectOption('1');
 await bp.getByRole('button',{name:'預覽帶入內容'}).click();
 await bp.getByText('找不到料號相符的訂單。').first().waitFor();
 for(const x of ['material-import.mjs','material-ui.mjs','xlsx-reader.mjs','vendor/fflate.mjs'])assert.ok(loaded.has('/'+x),'Missing served static asset '+x);
 await bp.getByRole('button',{name:'關閉'}).click();
 assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 p.once('dialog',d=>d.accept());
 await p.locator('.item-foot').filter({hasText:'測試同仁'}).getByRole('button',{name:'撤銷'}).click();
 await p.getByText('測試同仁 · 已撤銷').waitFor();
 await bp.reload();await bp.getByText('這是私有工作區。',{exact:false}).waitFor();
 assert.equal(await bp.locator('#orders').textContent(),'');
 console.log('Private hosted flow passed: real Postgres RLS/select, no anonymous state, strict cookie, only owner invites, one-use concurrency, CAS, browser add/redeem/revoke with two identities.');
};
try{await run();}
catch(e){console.error('Private hosted acceptance failed:',e.message);process.exitCode=1;}
finally{await browser?.close();if(server)await new Promise(r=>server.close(r));await pool?.end();await admin.end();}
