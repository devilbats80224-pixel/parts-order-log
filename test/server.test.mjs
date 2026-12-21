import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {app} from '../server.mjs';
let q;
const serve=async(t,db)=>{const s=app(db);await new Promise(r=>s.listen(0,'127.0.0.1',r));q='http://127.0.0.1:'+s.address().port;return ()=>new Promise(r=>s.close(r));};
const post=(p,headers={})=>fetch(q+'/api/state',{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(p)});
test('real SQLite preserves received status and PO after reopening; stale update does not win',async t=>{
 const folder=await mkdtemp('.test-db-');const db=folder+'/orders.sqlite';
 t.after(()=>rm(folder,{recursive:true,force:true}));
 let stop=await serve(t,db);
 try{
  let r=await post({type:'create',rows:[{partId:'sample-a',qty:'3'}]});assert.equal(r.status,200);
  let o=(await r.json()).orders[0]; assert.equal(o.totalCents,37500);
  r=await post({...o,type:'edit',po:'PO-DEMO',received:true});assert.equal(r.status,200);
  r=await post({...o,type:'edit',po:'STALE',received:false});assert.equal(r.status,422);
  r=await post({type:'field',label:'無效企圖'},{Origin:'https://example.invalid'});assert.equal(r.status,403);
 } finally{await stop();}
 stop=await serve(t,db);
 try{
  const s=await (await fetch(q+'/api/state')).json();
  assert.equal(s.orders[0].po,'PO-DEMO');assert.equal(s.orders[0].received,true);assert.equal(s.fields.length,0);
  const page=await fetch(q);assert.match(await page.text(),/料件訂單/);assert.match(page.headers.get('content-security-policy'),/frame-ancestors 'none'/);
 } finally{await stop();}
});
