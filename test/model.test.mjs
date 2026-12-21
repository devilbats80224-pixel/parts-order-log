import test from 'node:test';
import assert from 'node:assert/strict';
import { fresh, lookup, save, money } from '../public/model.mjs';
test('both identifiers match exactly, ignoring surrounding spaces and letter case',()=>{
 const s=fresh(); assert.equal(lookup(s,' demo-p-101 ').id,lookup(s,'DEMO-T-101').id);
 assert.equal(lookup(s,'101'),undefined);
});
test('two independent order rows retain original price, machine override, custom fields and arrival updates',()=>{
 const s=fresh(); save(s,{type:'field',label:'請購人'});
 const p=lookup(s,'DEMO-T-101'), q=lookup(s,'DEMO-T-102'), f=s.fields[0].id;
 save(s,{type:'create',rows:[{partId:p.id,qty:'3',machine:'測試替代機',custom:{[f]:'測試員'}},{partId:q.id,qty:'2'}]});
 const [b,a]=s.orders; assert.equal(a.totalCents,p.cents*3); assert.equal(a.machine,'測試替代機'); assert.equal(b.machine,q.machine);
 save(s,{type:'part',id:p.id,name:p.name,machine:p.machine,vendor:p.vendor,internal:p.internal,price:'0.10'});
 save(s,{type:'edit',id:a.id,version:a.version,eta:'2027-01-05',mr:'MR-1',po:'PO-1',received:true,custom:a.custom});
 assert.equal(s.orders[1].unitCents,p.cents); assert.equal(s.orders[1].received,true); assert.equal(s.orders[1].custom[f],'測試員');
 assert.throws(()=>save(s,{type:'edit',id:a.id,version:a.version,received:false}),/另一個人/);
});
test('reject duplicate identifiers, partial batch, invalid dates and excessive amounts',()=>{
 const s=fresh(); const p=s.parts[0];
 assert.throws(()=>save(s,{type:'part',name:'試',machine:'M',vendor:p.internal,price:'3'}),/重複/);
 assert.throws(()=>save(s,{type:'create',rows:[{partId:p.id,qty:1},{partId:p.id,qty:'1.3'}]}),/數量/);
 assert.equal(s.orders.length,0); assert.throws(()=>money('10.000'),/單價/); assert.throws(()=>money('1000000000001'),/單價/);
 save(s,{type:'create',rows:[{partId:p.id,qty:1}]}); const o=s.orders[0];
 assert.throws(()=>save(s,{type:'edit',id:o.id,version:o.version,eta:'2027-02-30'}),/日期/);
});
test('reorder custom fields by stable ID without changing saved order values; reject stale or duplicate order',()=>{
 const s=fresh();save(s,{type:'field',label:'請購人'});save(s,{type:'field',label:'費用類別'});
 const [a,b]=s.fields.map(f=>f.id);
 save(s,{type:'create',rows:[{partId:s.parts[0].id,qty:'1',custom:{[a]:'甲',[b]:'耗材'}}]});
 save(s,{type:'field-order',expected:[a,b],order:[b,a]});
 assert.deepEqual(s.fields.map(f=>f.id),[b,a]);
 assert.deepEqual(s.orders[0].custom,{[a]:'甲',[b]:'耗材'});
 assert.throws(()=>save(s,{type:'field-order',expected:[a,b],order:[b,a]}),/另一個人/);
 assert.throws(()=>save(s,{type:'field-order',expected:[b,a],order:[b,b]}),/排序/);
 assert.deepEqual(s.fields.map(f=>f.id),[b,a]);
});
