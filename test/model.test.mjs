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
 assert.throws(()=>save(s,{type:'part',name:'試',machine:'M',vendor:p.vendor,price:'3'}),/重複/);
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
test('all column aliases and ordering persist without rewriting identifiers or values',async()=>{
 const {layout}=await import('../public/model.mjs');
 const s=fresh();save(s,{type:'field',label:'請購人'});
 const id=s.fields[0].id,p=s.parts[0];
 save(s,{type:'create',rows:[{partId:p.id,qty:'2',custom:{[id]:'甲'}}]});
 const before=structuredClone({orders:s.orders,parts:s.parts,fields:s.fields});
 const expected=layout(s);
 assert.deepEqual(expected.slice(2,4).map(x=>x.label),['廠商料號','台積料號']);
 const changed=[...expected.slice(2),...expected.slice(0,2)].map(x=>
  x.id==='vendor'?{...x,label:'供應商編碼'}:x.id===id?{...x,label:'請購負責人'}:x);
 save(s,{type:'column-layout',expected,columns:changed});
 assert.deepEqual(layout(s),changed);assert.deepEqual({orders:s.orders,parts:s.parts,fields:s.fields},before);
 assert.equal(lookup(s,p.vendor).id,p.id);assert.equal(lookup(s,p.internal).id,p.id);
 assert.throws(()=>save(s,{type:'column-layout',expected,columns:changed}),/另一個人/);
 assert.throws(()=>save(s,{type:'field-order',expected:[id],order:[id]}),/另一個人/);
 assert.throws(()=>save(s,{type:'column-layout',expected:changed,columns:changed.map((x,i)=>i?x:{...x,label:changed[1].label})}),/重複/);
 assert.throws(()=>save(s,{type:'column-layout',expected:changed,columns:changed.slice(1)}),/欄位/);
 assert.throws(()=>save(s,{type:'field',label:'供應商編碼'}),/重複/);
 save(s,{type:'field',label:'批號'});
 assert.equal(layout(s).at(-1).label,'批號');
 assert.deepEqual(s.orders,before.orders);
});
test('catalog layout and custom values do not change order fields or existing IDs',async()=>{
 const {layout}=await import('../public/model.mjs');
 const s=fresh(),orderBefore=layout(s);
 save(s,{type:'field',scope:'parts',label:'保存位置'});
 const f=s.catalogFields[0].id;const p=s.parts[0];
 save(s,{type:'part',id:p.id,name:p.name,machine:p.machine,vendor:p.vendor,internal:p.internal,price:'125',custom:{[f]:'A1'}});
 const old=layout(s,'parts');
 const cols=[...old].reverse().map(x=>x.id===f?{...x,label:'存放區'}:x);
 save(s,{type:'column-layout',scope:'parts',expected:old,columns:cols});
 assert.deepEqual(layout(s,'parts'),cols);
 assert.deepEqual(layout(s),orderBefore);
 assert.equal(lookup(s,p.vendor).id,p.id);
 assert.equal(lookup(s,p.vendor).custom[f],'A1');
 save(s,{type:'part',id:p.id,name:p.name,machine:p.machine,vendor:p.vendor,internal:p.internal,price:'130'});
 assert.equal(lookup(s,p.vendor).custom[f],'A1');
});

test('one internal part number can select multiple distinct vendor offers without a silent first match',()=>{
 const s=fresh(), first=lookup(s,'DEMO-T-101');
 save(s,{type:'part',name:'替代品',machine:'M-ALT',vendor:'V-ALT',internal:first.internal,price:'89.90'});
 const alt=lookup(s,'V-ALT');
 assert.throws(()=>save(s,{type:'create',rows:[{partId:alt.id,qty:'2',key:'DEMO-P-102'}]}),/不符/);
 assert.throws(()=>save(s,{type:'create',rows:[{partId:alt.id,qty:'2',key:'V-ALT',offerRevision:{...alt,cents:1}}]}),/已更新/);
 assert.equal(alt.cents,8990);
 assert.equal(lookup(s,first.internal),undefined);
 assert.throws(()=>save(s,{type:'part',name:'誤重複',machine:'M',vendor:'ｖ-ａｌｔ',internal:'DIFFERENT',price:'3'}),/重複/);
 save(s,{type:'create',rows:[{partId:alt.id,qty:'3',key:first.internal}]});
 const o=s.orders[0];
 assert.equal(o.vendor,'V-ALT');assert.equal(o.internal,first.internal);assert.equal(o.totalCents,26970);assert.equal(o.machine,'M-ALT');
 save(s,{type:'part',id:alt.id,name:'新名稱',machine:'M-EDIT',vendor:'V-ALT',internal:first.internal,price:'100'});
 assert.equal(s.orders[0].unitCents,8990);assert.equal(s.orders[0].machine,'M-ALT');
 save(s,{type:'part',name:'跨欄代碼',machine:'M-CROSS',vendor:'DEMO-T-102',internal:'INT-CROSS',price:'12.00'});
 assert.equal(lookup(s,'DEMO-T-102'),undefined);assert.equal(lookup(s,'INT-CROSS').name,'跨欄代碼');
});
