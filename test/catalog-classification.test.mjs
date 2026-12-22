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

test('new model saves explicitly selected old and manually typed machines in one isolated branch',()=>{
 const s=m.fresh(), old=node(s,'model','先前機型'), oldTool=node(s,'machine','Tool A',old.id);
 save(s,{type:'edit-catalog-row',id:'sample-a',patch:{machine:'Tool A'}});
 save(s,{type:'create',rows:[{partId:'sample-a',machine:'ORDER-01',qty:1}]});
 const existing=structuredClone(s);
 const previousPath=m.catalogPathsForPart(s,s.parts[0]);
 assert.deepEqual(previousPath.map(path=>path.at(-1).id),[oldTool.id]);
 save(s,{type:'catalog-class',op:'create',kind:'model',label:'新機型',
   knownMachineKeys:['class:'+oldTool.id],manualMachineNames:'"TOOL B"、"tool a",C D1 D2\nD2' });
 const root=s.catalogClasses.find(x=>x.label==='新機型');
 const children=s.catalogClasses.filter(x=>x.parentId===root.id);
 assert.deepEqual(children.map(x=>x.label),['Tool A','TOOL B','C','D1','D2']);
 assert.deepEqual(s.catalogClasses.slice(0,2),existing.catalogClasses);
 assert.deepEqual(s.parts,existing.parts);
 assert.deepEqual(s.orders,existing.orders);
 assert.deepEqual(m.catalogPathsForPart(s,s.parts[0]),previousPath);
 assert.equal(m.catalogInClass(s,s.parts[0],root.id),false);
 save(s,{type:'catalog-links',id:'sample-a',mode:'add',classIds:[children[0].id]});
 save(s,{type:'catalog-class',op:'remove-tree',id:root.id});
 assert.equal(s.catalogClasses.some(x=>x.parentId===root.id||x.id===root.id),false);
 assert.deepEqual(s.orders,existing.orders);
 assert.equal(s.parts.length,existing.parts.length);
 assert.deepEqual(s.parts[0].classIds,[]);
});

test('selection groups only exact eligible unclassified rows, and removes only the new branch',()=>{
 const s=m.fresh(), old=node(s,'model','Endura'), foreign=node(s,'machine','HSSBA2',old.id);
 save(s,{type:'edit-catalog-row',id:'sample-a',patch:{machine:'HSSBA1'}});
 save(s,{type:'edit-catalog-row',id:'sample-b',patch:{machine:'HSSBA2',machineModel:'Endura'}});
 save(s,{type:'edit-catalog-row',id:'sample-c',patch:{machine:'HSSBA1'}});
 save(s,{type:'catalog-links',id:'sample-c',mode:'replace',classIds:[]});
 save(s,{type:'create',rows:[{partId:'sample-a',machine:'HSSBA1',qty:1}]});
 const existing=structuredClone(s);
 const recorded=m.newModelMachineCandidates(s).find(x=>x.label==='HSSBA1');
 assert.deepEqual(recorded.partIds,['sample-a']);
 const unchanged=structuredClone(s);
 assert.throws(()=>save(s,{type:'catalog-class',op:'create',kind:'model',label:'錯誤',knownMachineKeys:['bogus'],manualMachineNames:'A'}),/重新整理/);
 assert.deepEqual(s,unchanged);
 assert.throws(()=>save(s,{type:'catalog-class',op:'create',kind:'machine',parentId:old.id,label:'錯誤',knownMachineKeys:[recorded.key]}),/新增機型/);
 assert.deepEqual(s,unchanged);
 assert.throws(()=>save(s,{type:'catalog-class',op:'create',kind:'model',label:'Ｅｎｄｕｒａ',knownMachineKeys:[recorded.key]}),/相同名稱/);
 assert.deepEqual(s,unchanged);
 assert.throws(()=>save(s,{type:'catalog-class',op:'create',kind:'model',label:'未完成',knownMachineKeys:[recorded.key],manualMachineNames:'"OPEN'}),/雙引號/);
 assert.deepEqual(s,unchanged);
 save(s,{type:'catalog-class',op:'create',kind:'model',label:'新設備',
   knownMachineKeys:[recorded.key,'class:'+foreign.id],manualMachineNames:'hssba1 M3、M4,M5\nM5'});
 const branch=s.catalogClasses.find(x=>x.label==='新設備');
 const ids=Object.fromEntries(s.catalogClasses.filter(n=>n.parentId===branch.id).map(n=>[n.label,n.id]));
 assert.deepEqual(Object.keys(ids),['HSSBA1','HSSBA2','M3','M4','M5']);
 assert.deepEqual(s.parts[0],{...existing.parts[0],classIds:[ids.HSSBA1]});
 assert.deepEqual(s.parts.slice(1),existing.parts.slice(1));
 assert.equal(m.catalogInClass(s,s.parts[1],foreign.id),true);
 assert.equal(m.catalogInClass(s,s.parts[1],ids.HSSBA2),false);
 assert.deepEqual(s.orders,existing.orders);
 save(s,{type:'catalog-class',op:'remove-tree',id:branch.id});
 assert.deepEqual(s.catalogClasses,existing.catalogClasses);
 assert.deepEqual(s.parts,[{...existing.parts[0],classIds:[]},...existing.parts.slice(1)]);
 assert.deepEqual(s.orders,existing.orders);
});

test('inline machine cell reconciles displayed multi-tool list, retaining modules and a valid purchase default',()=>{
 const s=m.fresh(), a=node(s,'model','Model A'), b=node(s,'model','Model B');
 const a1=node(s,'machine','HSSBA1',a.id), a2=node(s,'machine','HSSBA2',a.id), b2=node(s,'machine','HSSBA2',b.id);
 const keep=node(s,'module','Kept module',a2.id), remove=node(s,'module','Removed module',a1.id);
 save(s,{type:'edit-catalog-row',id:'sample-a',patch:{machine:'HSSBA2',machineModel:'Model A',name:'Unchanged title',price:'11.50'}});
 save(s,{type:'catalog-links',id:'sample-a',mode:'add',classIds:[remove.id,keep.id],compatibilityNote:'Unchanged note'});
 save(s,{type:'catalog-links',id:'sample-b',mode:'add',classIds:[b2.id]});
 save(s,{type:'create',rows:[{partId:'sample-a',qty:1}]});
 const prior=structuredClone(s);
 assert.equal(m.catalogMachineInput(s,s.parts[0]),'HSSBA1、HSSBA2');
 save(s,{type:'catalog-machines',id:'sample-a',names:'HSSBA2 NEW3、NEW4,NEW5\nNEW5',defaultMachine:'HSSBA2'});
 assert.deepEqual(m.catalogMachineLabels(s,s.parts[0]),['HSSBA2','NEW3','NEW4','NEW5']);
 assert.deepEqual(s.parts[0].classIds,[keep.id]);
 assert.deepEqual(m.catalogPathsForPart(s,s.parts[0])[0].map(x=>x.id),[a.id,a2.id,keep.id]);
 assert.equal(m.purchaseDefaultMachine(s.parts[0]),'HSSBA2');
 assert.equal(s.parts[0].compatibilityNote,prior.parts[0].compatibilityNote);
 assert.equal(s.parts[0].cents,prior.parts[0].cents);
 assert.equal(s.parts[0].name,prior.parts[0].name);
 assert.deepEqual(s.catalogClasses,prior.catalogClasses);
 assert.deepEqual(s.parts.slice(1),prior.parts.slice(1));
 assert.deepEqual(s.orders,prior.orders);
 save(s,{type:'catalog-machines',id:'sample-a',names:'',defaultMachine:''});
 assert.deepEqual(m.catalogMachineLabels(s,s.parts[0]),[]);
 assert.deepEqual(s.parts[0].classIds,[]);
 assert.equal(m.purchaseDefaultMachine(s.parts[0]),'');
 assert.throws(()=>save(s,{type:'create',rows:[{partId:'sample-a',qty:1}]}),/機台/);
 save(s,{type:'create',rows:[{partId:'sample-a',machine:'Explicit override',qty:1}]});
 assert.equal(s.orders[0].machine,'Explicit override');
 save(s,{type:'edit-catalog-row',id:'sample-a',patch:{name:'Only title changes'}});
 assert.equal(s.parts[0].machine,'');
 assert.equal(s.parts[0].name,'Only title changes');
 assert.deepEqual(s.orders[1],prior.orders[0]);
});

test('inline machine editor requires genuine cross-model decisions and keeps exact chosen module paths',()=>{
 const s=m.fresh(), a=node(s,'model','Model A'), b=node(s,'model','Model B');
 const a1=node(s,'machine','SAME1',a.id), b1=node(s,'machine','SAME1',b.id);
 const aa=node(s,'module','Module A',a1.id), bb=node(s,'module','Module B',b1.id);
 save(s,{type:'edit-catalog-row',id:'sample-a',patch:{machine:'SAME1'}});
 const before=structuredClone(s);
 assert.throws(()=>save(s,{type:'catalog-machines',id:'sample-a',names:'SAME1',defaultMachine:'SAME1'}),/選擇|機型/);
 assert.deepEqual(s,before);
 save(s,{type:'catalog-links',id:'sample-a',mode:'add',classIds:[aa.id,bb.id]});
 assert.equal(m.catalogMachineInput(s,s.parts[0]),'SAME1');
 save(s,{type:'catalog-machines',id:'sample-a',names:'SAME1、"Manual A1 B2"',defaultMachine:'Manual A1 B2',choices:{SAME1:[b1.id]}});
 assert.deepEqual(s.parts[0].classIds,[bb.id]);
 assert.deepEqual(m.catalogMachineLabels(s,s.parts[0]),['SAME1','Manual A1 B2']);
 assert.equal(m.purchaseDefaultMachine(s.parts[0]),'Manual A1 B2');
 assert.equal(m.catalogMachineInput(s,s.parts[0]),'SAME1、"Manual A1 B2"');
});

test('inline machine editing honors the legacy 100-link allowance rather than the new-model 25-tool limit',()=>{
 const s=m.fresh(), parent=node(s,'model','Legacy model');
 const tools=Array.from({length:26},(_,i)=>node(s,'machine','LONG-'+(i+1),parent.id));
 save(s,{type:'catalog-links',id:'sample-a',mode:'add',classIds:tools.map(t=>t.id)});
 const p=s.parts[0];
 save(s,{type:'catalog-machines',id:p.id,names:m.catalogMachineInput(s,p),defaultMachine:tools[0].label});
 assert.deepEqual(s.parts[0].classIds,tools.map(t=>t.id));
 assert.equal(m.catalogMachineLabels(s,s.parts[0]).length,26);
 const afterLegacy=structuredClone(s);
 const over=Array.from({length:101},(_,i)=>'OVER-'+i).join('、');
 assert.throws(()=>save(s,{type:'catalog-machines',id:p.id,names:over,defaultMachine:''}),/100 台/);
 assert.deepEqual(s,afterLegacy);
 save(s,{type:'catalog-machines',id:p.id,names:[...tools.slice(1).map(t=>t.label),'NEW-27'].join('、'),
  defaultMachine:tools[1].label});
 assert.deepEqual(s.parts[0].classIds,tools.slice(1).map(t=>t.id));
 assert.equal(m.catalogMachineLabels(s,s.parts[0]).length,26);
 assert.equal(m.catalogMachineLabels(s,s.parts[0]).at(-1),'NEW-27');
 assert.deepEqual(s.catalogClasses,afterLegacy.catalogClasses);
});
