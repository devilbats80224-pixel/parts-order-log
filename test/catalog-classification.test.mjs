import test from 'node:test';
import assert from 'node:assert/strict';
import * as m from '../public/model.mjs';

const save=(s,a)=>m.save(s,{baseRevision:s.revision,...a});
const node=(s,kind,label,parentId='')=>{
 save(s,{type:'catalog-class',op:'create',kind,label,parentId});return s.catalogClasses.at(-1);
};

test('one offer can link to several machine/module paths and be reused via either code prefix',()=>{
 const s=m.fresh();
 const model=node(s,'model','Endura');
 const a=node(s,'machine','Tool A',model.id);
 const b=node(s,'machine','Tool B',model.id);
 const mod=node(s,'module','Preclean',a.id);
 const p=s.parts[0];
 save(s,{type:'catalog-links',id:p.id,mode:'add',classIds:[mod.id]});
 save(s,{type:'catalog-links',id:p.id,mode:'add',modelId:model.id,machineNames:'tool b、Tool C\nTool B'});
 assert.equal(s.parts.length,3);
 assert.deepEqual(m.catalogOffers(s,'demo-p-1').map(x=>x.id),['sample-a','sample-b','sample-c']);
 assert.deepEqual(m.catalogOffers(s,'DEMO-T-101').map(x=>x.id),[p.id]);
 assert.deepEqual(m.catalogOffers(s,'P-101').map(x=>x.id),[p.id]);
 assert.deepEqual(m.catalogOffers(s,' ＤＥＭＯ t 101 ').map(x=>x.id),[p.id]);
 assert.deepEqual(m.catalogOffers(s,'清潔').map(x=>x.id),[p.id]);
 assert.equal(m.catalogInClass(s,s.parts[0],a.id),true);
 assert.equal(m.catalogInClass(s,s.parts[0],b.id),true);
 assert.equal(m.catalogInClass(s,s.parts[0],mod.id),true);
 const c=s.catalogClasses.find(n=>n.label==='Tool C');
 assert.equal(m.catalogInClass(s,s.parts[0],c.id),true);
 assert.equal(s.parts[0].machine,p.machine,'catalog links never change the purchasing default');
 save(s,{type:'catalog-class',op:'rename',id:b.id,label:'New B'});
 assert.equal(m.catalogInClass(s,s.parts[0],b.id),true);
 save(s,{type:'catalog-links',id:p.id,mode:'replace',classIds:[mod.id,b.id]});
 assert.equal(m.catalogInClass(s,s.parts[0],c.id),false);
});

test('legacy is unclassified; memberships are durable, validated and do not change old order snapshots',()=>{
 const s=m.fresh(), model=node(s,'model','Tool Model'), tool=node(s,'machine','Tool A',model.id);
 assert.equal(m.catalogInClass(s,s.parts[0],'unclassified'),true);
 save(s,{type:'create',rows:[{partId:'sample-a',qty:1}]});const saved=structuredClone(s.orders[0]);
 save(s,{type:'catalog-links',id:'sample-a',mode:'add',classIds:[tool.id]});
 assert.throws(()=>save(s,{type:'catalog-links',id:'sample-a',mode:'replace',classIds:[model.id]}),/機台|模組/);
 assert.throws(()=>save(s,{type:'catalog-class',op:'remove',id:tool.id}),/關聯/);
 assert.throws(()=>m.save(s,{type:'catalog-links',id:'sample-a',mode:'replace',classIds:[],baseRevision:s.revision-1}),/更新/);
 const part=s.parts[0];
 save(s,{type:'part',id:part.id,name:'新名稱',machine:part.machine,vendor:part.vendor,internal:part.internal,price:'12.50'});
 assert.deepEqual(s.parts[0].classIds,[tool.id]);
 assert.deepEqual(s.orders[0],saved);
 save(s,{type:'part',name:'新零件',machine:'Tool A',vendor:'001020',price:'3',classId:tool.id});
 assert.equal(m.catalogOffers(s,'0010')[0].vendor,'001020');
 assert.equal(m.catalogInClass(s,s.parts.at(-1),tool.id),true);
});

test('flexible suggestions never loosen exact Excel matching or merge different offers',async()=>{
 const s=m.fresh();
 save(s,{type:'part',machine:'SIM',name:'第一選項',vendor:'00-123',price:'1'});
 save(s,{type:'part',machine:'SIM',name:'第二選項',vendor:'00123',price:'1'});
 const [a,b]=s.parts.slice(-2);
 assert.deepEqual(m.catalogOffers(s,'00123').map(p=>p.id),[a.id,b.id]);
 save(s,{type:'create',rows:[{partId:a.id,qty:1}]});
 const {previewRows}=await import('../public/material-import.mjs');
 const [closeButNotExact]=previewRows([{line:2,cells:['00123','123']}],{part:0,mr:1},s.orders);
 assert.deepEqual(closeButNotExact.candidates,[]);
 assert.throws(()=>save(s,{type:'create',rows:[{partId:a.id,qty:1,key:'00123'}]}),/不符/);
});

test('typing a known machine gives old and new unlinked rows the same model and category without editing records',async()=>{
 const {catalogInClass,catalogModelLabels}=await import('../public/model.mjs');
 const s={catalogClasses:[
  {id:'m1',kind:'model',label:'Model A',parentId:''},
  {id:'t1',kind:'machine',label:'FIX-TOOL-1',parentId:'m1'},
  {id:'t2',kind:'machine',label:'FIX-TOOL-2',parentId:'m1'},
  {id:'sub',kind:'module',label:'Module',parentId:'t2'},
 ],parts:[{id:'linked',machine:'FIX-TOOL-1',classIds:['t1','t2']},{id:'typed',machine:'  ＦＩＸ-ＴＯＯＬ-２ '}],orders:[]};
 const before=structuredClone(s);
 assert.deepEqual(catalogModelLabels(s,s.parts[1]),['Model A']);
 assert.equal(s.parts.filter(p=>catalogInClass(s,p,'m1')).length,2);
 assert.equal(s.parts.filter(p=>catalogInClass(s,p,'t2')).length,2);
 assert.equal(catalogInClass(s,s.parts[1],'sub'),false);
 assert.equal(catalogInClass(s,s.parts[1],'unclassified'),false);
 assert.deepEqual(s,before);
 s.catalogClasses.push({id:'m2',kind:'model',label:'Model B',parentId:''},{id:'repeat',kind:'machine',label:'FIX-TOOL-2',parentId:'m2'});
 assert.equal(catalogInClass(s,s.parts[1],'unclassified'),true);
 assert.equal(catalogInClass(s,{...s.parts[1],machineModel:'Model B'},'repeat'),true);
 assert.equal(catalogInClass(s,s.parts[0],'repeat'),false);
});

test('removing a linked category tree detaches just that branch, and explicit uncheck stays off',()=>{
 const s=m.fresh();
 const first=node(s,'model','Model A'), second=node(s,'model','Model B');
 const ta=node(s,'machine','FIX-TOOL-A',first.id), tb=node(s,'machine','FIX-TOOL-B',second.id);
 const ma=node(s,'module','Module A',ta.id);
 save(s,{type:'edit-catalog-row',id:'sample-a',patch:{machine:'FIX-TOOL-A'}});
 save(s,{type:'catalog-links',id:'sample-a',mode:'replace',classIds:[]});
 assert.equal(m.catalogInClass(s,s.parts[0],ta.id),false);
 save(s,{type:'catalog-links',id:'sample-a',mode:'automatic'});
 assert.equal(m.catalogInClass(s,s.parts[0],ta.id),true);
 save(s,{type:'catalog-links',id:'sample-a',mode:'replace',classIds:[ma.id,tb.id]});
 save(s,{type:'catalog-links',id:'sample-b',mode:'replace',classIds:[ma.id]});
 save(s,{type:'row-remove',scope:'parts',id:'sample-b'});
 save(s,{type:'create',rows:[{partId:'sample-a',qty:1}]});
 const before=structuredClone(s.orders);
 save(s,{type:'catalog-class',op:'remove-tree',id:first.id});
 assert.deepEqual(s.catalogClasses.map(n=>n.id),[second.id,tb.id]);
 assert.deepEqual(s.parts.find(p=>p.id==='sample-a').classIds,[tb.id]);
 assert.deepEqual(s.removedParts.find(e=>e.record.id==='sample-b').record.classIds,[]);
 assert.deepEqual(s.orders,before);
});

test('same-line machine lists, explicit links and default purchase machine stay consistent',()=>{
 const s=m.fresh(), model=node(s,'model','Model A');
 const a=node(s,'machine','FIX-A1',model.id),b=node(s,'machine','FIX-A2',model.id);
 assert.deepEqual(m.splitMachineNames('FIX-A1、 FIX-A2'),['FIX-A1','FIX-A2']);
 assert.deepEqual(m.splitMachineNames('FIX-A1 + FIX-A2'),['FIX-A1','FIX-A2']);
 assert.deepEqual(m.splitMachineNames('FIX-A1 FIX-A2'),['FIX-A1','FIX-A2']);
 assert.deepEqual(m.splitMachineNames('Fixture Tool A'),['Fixture Tool A']);
 save(s,{type:'edit-catalog-row',id:'sample-a',patch:{machine:'FIX-A1、FIX-A2',machineModel:'Model A'}});
 assert.deepEqual(m.catalogMachineLabels(s,s.parts[0]),['FIX-A1','FIX-A2']);
 assert.equal(m.catalogInClass(s,s.parts[0],a.id),true);
 assert.equal(m.catalogInClass(s,s.parts[0],b.id),true);
 save(s,{type:'catalog-links',id:'sample-a',mode:'replace',classIds:[a.id,b.id]});
 assert.deepEqual(m.catalogMachineLabels(s,s.parts[0]),['FIX-A1','FIX-A2']);
 save(s,{type:'create',rows:[{partId:'sample-a',qty:1}]});
 assert.equal(s.orders[0].machine,'FIX-A1');
});


test('explicit candidate selection and shared compatibility note preserve existing parts and purchase data',()=>{
 const s=m.fresh(),a=node(s,'model','Model A'),b=node(s,'model','Model B');
 const ta=node(s,'machine','FIX-A1',a.id),tb=node(s,'machine','FIX-B1',b.id);
 save(s,{type:'edit-catalog-row',id:'sample-a',patch:{machine:'FIX-A2',machineModel:'Model A'}});
 save(s,{type:'edit-catalog-row',id:'sample-b',patch:{machine:'FIX-B2',machineModel:'Model B'}});
 const before=structuredClone(s);
 assert.deepEqual(m.catalogMachineCandidates(s,a.id).filter(v=>v.label.startsWith('FIX')).map(v=>v.label),['FIX-A1','FIX-A2']);
 assert.deepEqual(s,before);
 const ma=node(s,'module','Preclean',ta.id),mb=node(s,'module','Preclean',tb.id);
 save(s,{type:'catalog-links',id:'sample-a',mode:'replace',classIds:[ma.id,mb.id],compatibilityNote:'合成：需相同模組'});
 assert.equal(s.parts[0].compatibilityNote,'合成：需相同模組');
 assert.equal(m.catalogPath(s,ma.id)[1].id,ta.id);assert.equal(m.catalogPath(s,mb.id)[1].id,tb.id);
 save(s,{type:'catalog-links',id:'sample-a',mode:'add',classIds:[ta.id]});
 assert.equal(s.parts[0].compatibilityNote,'合成：需相同模組');
});
