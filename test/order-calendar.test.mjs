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
