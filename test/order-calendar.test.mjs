import test from 'node:test';
import assert from 'node:assert/strict';
import {filterOrderBatches,numberedOrderBatches,orderPeriods} from '../public/model.mjs';
const row=(id,batchId,batchOpenedAt,machine)=>({id,batchId,batchOpenedAt,machine,name:'test',qty:1,unitCents:100});
test('Taipei calendar uses immutable opening timestamp and full-list order number before filtering',()=>{
 const s={orders:[row('x3','new','2026-01-01T17:30:00Z','Newest'),
  row('x4','old','2025-12-31T15:59:00Z','Appended'),
  row('x2','middle','2025-12-31T16:01:00Z','Middle'),
  row('x1','old','2025-12-31T15:59:00Z','Original')]};
 assert.deepEqual(numberedOrderBatches(s).map(g=>[g.id,g.number]),[['old',1],['middle',2],['new',3]]);
 const filtered=filterOrderBatches(s,{from:'2026-01-01',to:'2026-01-01',query:'第 2 單'});
 assert.deepEqual(filtered.map(g=>[g.id,g.number]),[['middle',2]]);
 const periods=orderPeriods(filterOrderBatches(s));
 assert.deepEqual(periods.map(y=>[y.id,y.count]),[['y:2026',2],['y:2025',1]]);
 assert.deepEqual([...periods[0].months.get('2026-01').days.keys()],['2026-01-02','2026-01-01']);
 assert.equal(periods[1].months.get('2025-12').days.get('2025-12-31').groups[0].rows.length,2);
});

test('機型 starts at the left of legacy order layouts, remains editable and separate from 機台',async()=>{
 const {fresh,layout,save}=await import('../public/model.mjs');
 const s=fresh();
 s.columnLayout=[{id:'vendor',label:'供應商編碼'},{id:'machine',label:'機台'}];
 assert.deepEqual(layout(s).slice(0,3).map(x=>x.id),['machineModel','vendor','machine']);
 assert.equal(layout(s)[0].label,'機型');
 assert.equal(layout(s,'parts')[0].id,'machineModel');
 let next=save(s,{type:'create',rows:[{partId:'sample-a',qty:1,machineModel:'Fixture A',machine:'TOOL-8'}]});
 let order=next.orders[0];
 assert.deepEqual([order.machineModel,order.machine],['Fixture A','TOOL-8']);
 next=save(next,{type:'edit-row',id:order.id,version:order.version,patch:{machineModel:'Fixture B'}});
 order=next.orders[0];
 assert.deepEqual([order.machineModel,order.machine],['Fixture B','TOOL-8']);
 assert.equal(filterOrderBatches(next,{query:'Fixture B TOOL-8'}).length,1);
});

test('order note survives append and is searchable without changing the first opening time',async()=>{
 const {fresh,save,orderBatches,filterOrderBatches}=await import('../public/model.mjs');
 const s=fresh(), line={partId:'sample-a',qty:1};
 save(s,{type:'create',batchNote:'  測試員 供應商回覆  ',rows:[line,line]});
 const first=orderBatches(s)[0];
 assert.equal(first.note,'測試員 供應商回覆');
 save(s,{type:'create',batchId:first.id,batchNote:'不覆蓋',rows:[line]});
 assert.equal(orderBatches(s)[0].note,first.note);
 assert.equal(orderBatches(s)[0].openedAt,first.openedAt);
 assert.equal(filterOrderBatches(s,{query:'測試員 供應商'}).length,1);
 assert.throws(()=>save(s,{type:'create',batchNote:'x'.repeat(301),rows:[line]}),/過長/);
});

test('quick status separates whole orders and keeps all rows of an incomplete order',()=>{
 const date='2026-01-01T12:00:00Z';
 const s={orders:[
  {...row('x','mixed',date,'A'),received:true},
  {...row('y','mixed',date,'B'),received:false},
  {...row('z','complete',date,'C'),received:true}
 ]};
 const pending=filterOrderBatches(s,{orderArrival:'open'});
 assert.deepEqual(pending.map(g=>[g.id,g.visibleRows.length]),[['mixed',2]]);
 assert.deepEqual(filterOrderBatches(s,{orderArrival:'received'}).map(g=>g.id),['complete']);
});

test('once handed off, 第 2 單 remains the same through removal, append and restore',async()=>{
 const {fresh,save,numberedOrderBatches,filterOrderBatches}=await import('../public/model.mjs');
 const s=fresh();
 const older={...row('a','old','2026-01-01T01:00:00Z','Old'),version:1};
 const middle={...row('b','keep','2026-01-01T02:00:00Z','Keep'),batchNote:'交接測試',version:1};
 const newest={...row('c','new','2026-01-01T03:00:00Z','New'),version:1};
 s.orders=[newest,middle,older];
 const keys=()=>Object.fromEntries(numberedOrderBatches(s).map(g=>[g.id,g.number]));
 assert.deepEqual(keys(),{old:1,keep:2,new:3});
 save(s,{type:'row-remove',scope:'orders',id:older.id,version:older.version,baseRevision:s.revision,actor:'TEST-E001'});
 assert.equal(filterOrderBatches(s,{query:'第 2 單'})[0]?.id,'keep');
 assert.deepEqual(keys(),{keep:2,new:3});
 save(s,{type:'create',batchId:middle.batchId,rows:[{partId:'sample-a',qty:1}]});
 const candidate=filterOrderBatches(s,{query:'第 2 單',from:'2026-01-01',orderArrival:'open'})[0];
 assert.equal(candidate.id,'keep');assert.equal(candidate.note,'交接測試');assert.equal(candidate.openedAt,'2026-01-01T02:00:00.000Z');
 save(s,{type:'create',rows:[{partId:'sample-a',qty:1}]});
 const extra=s.orders[0];assert.equal(keys()[extra.batchId],4);
 save(s,{type:'row-remove',scope:'orders',id:extra.id,version:extra.version,baseRevision:s.revision,actor:'TEST-E001'});
 save(s,{type:'create',rows:[{partId:'sample-a',qty:1}]});
 assert.equal(keys()[s.orders[0].batchId],5);
 save(s,{type:'row-restore',scope:'orders',id:older.id,version:s.removedOrders.find(x=>x.record.id===older.id).record.version,baseRevision:s.revision,actor:'TEST-E001'});
 assert.equal(keys().old,1);assert.equal(keys().keep,2);
});

test('editing a batch note changes only selected active and archived member notes; append and restore retain it',async()=>{
 const {fresh,save,orderBatches,filterOrderBatches}=await import('../public/model.mjs');
 const s=fresh(),line={partId:'sample-a',qty:1};
 save(s,{type:'create',batchNote:'原批次',rows:[line,line]});
 const g=orderBatches(s)[0],archived=g.rows[0],active=g.rows[1];
 save(s,{type:'row-remove',scope:'orders',id:archived.id,version:archived.version,baseRevision:s.revision,actor:'TEST-E001'});
 save(s,{type:'create',batchNote:'其他批次',rows:[line]});
 const other=s.orders.find(x=>x.batchId!==g.id),otherBefore=structuredClone(other),oldTrash=structuredClone(s.removedOrders[0]),activeBefore=structuredClone(active);
 assert.throws(()=>save(s,{type:'batch-note',batchId:g.id,baseRevision:s.revision-1,note:'不准寫'}),/重新載入/);
 save(s,{type:'batch-note',batchId:g.id,baseRevision:s.revision,note:'更新交期進度'});
 assert.deepEqual(s.orders.find(x=>x.id===other.id),otherBefore);
 const updated=s.orders.find(x=>x.id===active.id);
 assert.equal(updated.batchNote,'更新交期進度');assert.equal(updated.version,activeBefore.version+1);
 assert.equal(updated.createdAt,activeBefore.createdAt);assert.equal(updated.batchOpenedAt,activeBefore.batchOpenedAt);
 assert.equal(s.removedOrders[0].removedAt,oldTrash.removedAt);assert.equal(s.removedOrders[0].index,oldTrash.index);
 assert.equal(s.removedOrders[0].record.batchNote,'更新交期進度');
 save(s,{type:'create',batchId:g.id,rows:[line]});
 const restored=s.removedOrders[0].record;save(s,{type:'row-restore',scope:'orders',id:restored.id,version:restored.version,baseRevision:s.revision,actor:'TEST-E001'});
 assert.ok(orderBatches(s).find(x=>x.id===g.id).rows.every(x=>x.batchNote==='更新交期進度'));
 assert.equal(filterOrderBatches(s,{query:'更新交期'}).length,1);
 save(s,{type:'batch-note',batchId:g.id,baseRevision:s.revision,note:''});
 assert.ok(orderBatches(s).find(x=>x.id===g.id).rows.every(x=>x.batchNote===''));
});
