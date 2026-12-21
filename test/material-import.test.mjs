import test from 'node:test';
import assert from 'node:assert/strict';
import {fresh,save} from '../public/model.mjs';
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
