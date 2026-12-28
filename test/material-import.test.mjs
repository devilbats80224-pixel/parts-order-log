import test from 'node:test';
import assert from 'node:assert/strict';
import {fresh,save,orderBatches} from '../public/model.mjs';
import {previewRows, propose, chooseHeader} from '../public/material-import.mjs';

test('header aliases are editable and duplicate part numbers require a deliberate order selection',()=>{
 const s=fresh();save(s,{type:'create',rows:[{partId:'sample-a',qty:'1'},{partId:'sample-a',qty:'2'}]});
 const input=[{line:5,cells:['領料單']},{line:7,cells:['台積料號','品名','MR單號','PO','自己取名']},{line:8,cells:['DEMO-T-101','樣例','000012',' PO-22 ','2027-01-01']}];
 const {row,mapping}=chooseHeader(input,s.fields);
 assert.equal(row,1);assert.deepEqual(mapping,{part:0,name:1,mr:2,po:3});
 const [p]=previewRows(input.slice(row+1),{...mapping,eta:4},s.orders);
 assert.equal(p.candidates.length,2);assert.equal(p.orderId,'');assert.equal(p.values.mr,'000012');
 assert.equal(propose(p,p.candidates[0].id).updates.eta,'2027-01-01');
});
test('strict single transaction preserves snapshots, blocks overwrites and rejects stale, duplicate and unknown targets',()=>{
 const s=fresh();save(s,{type:'field',label:'領料單備註'});
 const f=s.fields[0].id,key='custom:'+f;
 save(s,{type:'create',rows:[{partId:'sample-a',qty:'1',eta:'2027-01-01',received:true,po:'PO-STAYS'},{partId:'sample-b',qty:'2'}]});
 const [b,a]=JSON.parse(JSON.stringify(s.orders));
 const update={id:a.id,version:a.version,part:'DEMO-T-101',updates:{mr:'00012',[key]:'驗收'}};
 const other={id:b.id,version:b.version,part:'DEMO-P-102',updates:{po:'PO-B'}};
 const perform=(rows)=>save(s,{type:'material-import',rows});
 assert.throws(()=>perform([other,{...update,updates:{po:'PO-WRONG'}}]),/覆蓋/);
 assert.deepEqual(s.orders,[b,a]);
 assert.throws(()=>perform([other,{...update,part:'DEMO-T-102'}]),/料號/);
 assert.throws(()=>perform([other,other]),/重複/);
 assert.throws(()=>perform([{...other,updates:{qty:'99'}}]),/欄位/);
 assert.throws(()=>perform([{...other,updates:{eta:'2027-02-30'}}]),/日期/);
 perform([other,update]);
 const [bs,as]=s.orders;assert.equal(bs.po,'PO-B');
 for(const field of ['id','createdAt','vendor','internal','name','machine','qty','unitCents','totalCents','eta','received','po'])assert.equal(as[field],a[field]);
 assert.equal(as.mr,'00012');assert.equal(as.custom[f],'驗收');assert.throws(()=>perform([update]),/版本/);
});

test('batch-scoped Excel preview and server refuse the same part in another batch atomically',()=>{
 const s=fresh();
 save(s,{type:'create',rows:[{partId:'sample-a',qty:'1'}]});
 const first=s.orders[0];
 save(s,{type:'create',rows:[{partId:'sample-a',qty:'1'}]});
 const second=s.orders[0], input=[{line:2,cells:['DEMO-T-101','00123']}];
 const [scoped]=previewRows(input,{part:0,mr:1},s.orders,first.batchId);
 assert.deepEqual(scoped.candidates.map(o=>o.id),[first.id]);
 const [ambiguous]=previewRows(input,{part:0,mr:1},s.orders);
 const firstUpdate=propose(scoped,first.id);
 const secondUpdate=propose(ambiguous,second.id);
 const before=structuredClone(s);
 assert.throws(()=>save(s,{type:'material-import',batchId:first.batchId,rows:[firstUpdate,secondUpdate]}),/指定批次/);
 assert.deepEqual(s,before);
 assert.throws(()=>save(s,{type:'material-import',batchId:'missing',rows:[firstUpdate]}),/批次/);
 save(s,{type:'material-import',batchId:first.batchId,rows:[firstUpdate]});
 assert.equal(s.orders.find(o=>o.id===first.id).mr,'00123');
 assert.equal(s.orders.find(o=>o.id===second.id).mr,'');
});

test('opening time keeps the first batch instant, even after removal, append or Excel fill',async()=>{
 const s=fresh();
 save(s,{type:'create',rows:[{partId:'sample-a',qty:1},{partId:'sample-b',qty:1}]});
 const [later,first]=s.orders, batchId=first.batchId;
 // Model a previously saved batch without the new timestamp field.
 delete first.batchOpenedAt; delete later.batchOpenedAt;
 first.createdAt='2026-12-22T17:04:58.000Z';later.createdAt='2026-12-23T03:12:13.000Z';
 save(s,{type:'row-remove',scope:'orders',id:first.id,version:first.version,baseRevision:s.revision,actor:'TEST-E001'});
 assert.equal(orderBatches(s)[0].openedAt,'2026-12-22T17:04:58.000Z');
 const {formatOpenedAt}=await import('../public/model.mjs');
 assert.equal(formatOpenedAt(orderBatches(s)[0].openedAt),'2026-12-23 01:04');
 assert.equal(formatOpenedAt(undefined),'時間未記錄');
 save(s,{type:'create',batchId,rows:[{partId:'sample-a',qty:3}]});
 const added=s.orders[0];
 assert.equal(added.batchOpenedAt,'2026-12-22T17:04:58.000Z');
 save(s,{type:'material-import',batchId,rows:[{id:added.id,version:added.version,part:'DEMO-T-101',updates:{mr:'010'}}]});
 assert.equal(orderBatches(s)[0].openedAt,'2026-12-22T17:04:58.000Z');
 const newest=fresh();
 save(newest,{type:'create',rows:[{partId:'sample-a',qty:1}]});
 assert.equal(newest.orders[0].batchOpenedAt,newest.orders[0].createdAt);
});

test('date and mixed keywords locate the batch using Taipei opening day, not its last edit',async()=>{
 const s=fresh();
 save(s,{type:'create',rows:[{partId:'sample-a',qty:1,machine:'EXAMPLE-A'}]});
 save(s,{type:'create',rows:[{partId:'sample-a',qty:2,machine:'EXAMPLE-B'}]});
 const [other,target]=s.orders;
 target.createdAt=target.batchOpenedAt='2026-12-22T16:01:00.000Z';
 other.createdAt=other.batchOpenedAt='2026-12-22T15:59:00.000Z';
 target.updatedAt='2026-12-25T00:00:00.000Z';
 const model=await import('../public/model.mjs');
 const found=model.filterOrderBatches?.(s,{from:'2026-12-23',to:'2026-12-23',query:'example-a demo-t-101 00:01'});
 assert.deepEqual(found?.map(g=>[g.id,g.visibleRows[0].id]),[[target.batchId,target.id]]);
 assert.deepEqual(model.filterOrderBatches(s,{from:'2026-12-25',to:'2026-12-25'}),[]);
 assert.deepEqual(model.filterOrderBatches(s,{query:model.orderBatchReference(other.batchId)}).map(g=>g.id),[other.batchId]);
});
