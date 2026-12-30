import test from 'node:test';import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';import {createHash} from 'node:crypto';
import {guideContents,guideFiles,verifySupplementalReceipt,verifyCurrentGuideReceipt,verifyIntentReauditReceipt,verifyOrderTrashGuideReceipt,verifyMemberGuideReceipt,verifyDailyGuideReceipt} from '../scripts/illustrated-sop.mjs';import {app} from '../server.mjs';
test('actual packaged existing-template guide is public static only, no versioned duplicate, exact PNG type and bytes',async()=>{
 const src=new URL('../illustrated-sop/',import.meta.url),dist=new URL('../dist/',import.meta.url);
 const appFiles=new Map(await Promise.all(['index.html','app.mjs','model.mjs','style.css'].map(async p=>[p,await readFile(new URL('../public/'+p,import.meta.url))])));
 const files=await guideContents(src,appFiles);assert.equal(files.size,55);
 const html=(await readFile(new URL('index.html',src),'utf8'));const workflow=html.indexOf('data-guide-section="workflow"'),appendix=html.indexOf('data-guide-section="appendix"');assert.ok(workflow>=0&&appendix>workflow);for(const id of ['01-library','02-order','03-track','04-excel'])assert.ok(html.indexOf('id="'+id+'"')>workflow&&html.indexOf('id="'+id+'"')<appendix);for(const id of ['05-edit','06-note','07-remove','08-column','09-class','10-link','11-photo','12-members'])assert.ok(html.indexOf('id="'+id+'"')>appendix);assert.match(html,/完整工作流程/);assert.match(html,/功能與按鈕詳解/);assert.doesNotMatch(html,/<a[^>]+href="images\//);assert.equal((html.match(/class="actual-red-frame /g)||[]).length,58);
 const classSection=html.match(/<section class="step"[^>]*id="m-09-class">.*?<\/section>/s)[0],catalogSection=html.match(/<section class="step"[^>]*id="m-01-library">.*?<\/section>/s)[0];assert.match(classSection,/09-class-mobile\.png/);assert.doesNotMatch(classSection,/01-add/);assert.match(catalogSection,/01-add-mobile\.png/);assert.match(html,/手機操作：領料單 Excel 的選檔入口（尚未選檔）/);assert.match(html,/選擇供應料件/);assert.match(html,/匯出整張單 Excel/);
 const receipt=JSON.parse(await readFile(new URL('capture.json',src),'utf8'));
 const popup=receipt.popupGuide;assert.equal(popup.raw.actualNativeChooser,true);assert.equal(popup.raw.productionWrites,false);assert.equal(popup.raw.privateFilesRead,false);assert.equal(popup.published.length,6);assert.equal(popup.raw.captures[1].sha256,popup.raw.captures[2].sha256);assert.doesNotMatch(html,/src="images\/material-preview-button-desktop\.png"/);

 const trash=verifyOrderTrashGuideReceipt(receipt);assert.equal(trash.captures.length,6);
 const trashSection=[...html.matchAll(/<section class="step" data-origin-topic="07-remove"[^>]*>.*?<\/section>/gs)].map(x=>x[0]).join("");
 for(const q of trash.captures)assert.ok(trashSection.includes('images/'+q.name));
 assert.doesNotMatch(trashSection,/未保存獨立圖片/);assert.match(trashSection,/成員管理/);
 const badTrash=structuredClone(receipt);badTrash.orderTrashGuide.captures[0].frames[0][0]++;
 assert.throws(()=>verifyOrderTrashGuideReceipt(badTrash),/Exact hosted order trash receipt mismatch/);
 const daily=verifyDailyGuideReceipt(receipt);assert.equal(daily.captures.length,6);const badDaily=structuredClone(receipt);badDaily.dailyGuide.captures[0].sha256="0".repeat(64);assert.throws(()=>verifyDailyGuideReceipt(badDaily),/Exact daily workspace guide receipt mismatch/);
 const member=verifyMemberGuideReceipt(receipt);assert.equal(member.captures.length,4);assert.equal(member.sourceCapture.captures.length,6);
 const memberSection=[...html.matchAll(/<section class="step" data-origin-topic="12-members"[^>]*>.*?<\/section>/gs)].map(x=>x[0]).join("");for(const q of member.captures)assert.ok(memberSection.includes('images/'+q.name));
 assert.doesNotMatch(memberSection,/member-permission-desktop\.png/);assert.match(memberSection,/沒有操作正式訂單/);
 const badMember=structuredClone(receipt);badMember.memberGuide.captures[0].sha256='0'.repeat(64);assert.throws(()=>verifyMemberGuideReceipt(badMember),/Exact isolated member guide receipt mismatch/);


 const intent=verifyIntentReauditReceipt(receipt);assert.equal(intent.captures.length,10);const wrongIntent=structuredClone(receipt);wrongIntent.intentReaudit.mobileCorrection.receipt.checks[0].writes=1;assert.throws(()=>verifyIntentReauditReceipt(wrongIntent),/Actual intent re-audit receipt mismatch/);assert.equal(verifySupplementalReceipt(receipt),true);const current=verifyCurrentGuideReceipt(receipt);assert.equal(current.captures.length,10);const bad=structuredClone(receipt);bad.currentGuide.captures[0].sha256="0".repeat(64);assert.throws(()=>verifyCurrentGuideReceipt(bad),/Current actual guide receipt mismatch/);
 const invalid=structuredClone(receipt);invalid.extra.checks[0].originalTimeUnchanged=false;assert.throws(()=>verifySupplementalReceipt(invalid),/supplemental synthetic guide receipt/);
 const duplicate=structuredClone(receipt);duplicate.extra.captures[1]=duplicate.extra.captures[0];assert.throws(()=>verifySupplementalReceipt(duplicate),/Supplemental screenshot receipt mismatch/);

 const wrongCorrection=structuredClone(receipt);wrongCorrection.visualCorrection.current[0].sha256='0'.repeat(64);assert.throws(()=>verifySupplementalReceipt(wrongCorrection),/visual correction receipt mismatch/);
 const wrongCurrent=structuredClone(receipt);wrongCurrent.captures.find(q=>q.name===receipt.visualCorrection.current[0].name).bytes++;assert.throws(()=>verifySupplementalReceipt(wrongCurrent),/corrected screenshot receipt mismatch/);
 const changed=new Map(appFiles);changed.set('style.css',Buffer.from('new layout'));changed.set('app.mjs',Buffer.from('new feature'));
 const independent=await guideContents(src,changed);assert.deepEqual(independent,files,'historical guide evidence remains exact on independent app releases');
 const server=app(':memory:');await new Promise(r=>server.listen(0,'127.0.0.1',r));
 try{const base='http://127.0.0.1:'+server.address().port;const version=JSON.parse(await readFile(new URL('_release.json',dist))).version;
 for(const name of guideFiles){const r=await fetch(base+'/'+name);assert.equal(r.status,200,name);if(name.endsWith('.png'))assert.equal(r.headers.get('content-type'),'image/png');assert.deepEqual(Buffer.from(await r.arrayBuffer()),files.get(name));}
 assert.equal((await fetch(base+'/_build/'+version+'/sop/index.html')).status,404);
 assert.equal((await fetch(base+'/sop/capture.json')).status,404);
 }finally{await new Promise(r=>server.close(r));}
});

// Every authentic captured picture must carry its own red numbered action,
// not just a separate paragraph or an annotation-free gallery.
test('every real operation screenshot has on-image ordered action labels and adjacent instructions',async()=>{
 const html=await readFile(new URL('../illustrated-sop/index.html',import.meta.url),'utf8');
 const figures=[...html.matchAll(/<figure[^>]*>[\s\S]*?<\/figure>/g)].map(m=>m[0]);
 assert.equal(figures.length,53);
 let total=0;
 for(const figure of figures){
  const image=figure.match(/<img[^>]+src="images\/([^"]+)"/);
  assert.ok(image);
  const labels=[...figure.matchAll(/<span class="sop-step-label [^"]+">([^<]+)<\/span>/g)];
  assert.ok(labels.length>=1,image[1]+' missing on-image action');
  for(const label of labels){assert.match(label[1],/^\d+-\d+(?:\.\d+)? .+/);assert.match(label[1],/[㐀-鿿]/);}
  const inside=figure.lastIndexOf('class="sop-step-label'),after=figure.indexOf('class="sop-picture-instruction"');
  assert.ok(inside>figure.indexOf('<img')&&after>inside&&after<figure.indexOf('</figure>'),image[1]+' missing adjacent instruction');
  total+=labels.length;
 }
 assert.equal(total,74);
});

test('red action annotations state actual operation purpose',async()=>{const redHTML=(await import('node:fs/promises')).readFile;const red=await redHTML(new URL('../illustrated-sop/index.html',import.meta.url),'utf8');assert.ok(red.includes(">1-2 建立未收錄料件<"));assert.ok(!red.includes(">1-2 點新增料件<"));});

test('each isolated actual public manufacturer operation has before, editable state, and saved result',async()=>{
 const src=new URL('../illustrated-sop/',import.meta.url),html=await readFile(new URL('index.html',src),'utf8'),r=JSON.parse(await readFile(new URL('capture.json',src),'utf8'));
 const s=r.publicMissingOperations;assert.ok(s.sources.every(q=>q.noProductionWrites&&q.outward===0&&q.priceZeroNotQuotation));assert.equal(s.sources[0].checks.actualEdit,true);assert.equal(s.sources[0].checks.actualNote,true);assert.equal(s.sources[1].checks.actualAssociation,true);assert.equal(s.sources[1].checks.noDuplicate,true);
 for(const [id,count] of [['05-edit',3],['06-note',3],['10-link',5]]){
  const sections=[...html.matchAll(new RegExp('<section class="step" data-origin-topic="'+id+'" data-guide-mode="desktop"[^>]*>.*?</section>','gs'))].map(m=>m[0]);assert.equal(sections.join('').match(/<figure class="desktop">/g).length,count);assert.ok(sections.every(a=>a.includes('公開廠商料號 HT5790S-25')&&a.includes('零元不是正式報價')));
 }
});

test('real hosted owner photo selection and readback is verified, not a mock or production write',async()=>{
 const src=new URL('../illustrated-sop/',import.meta.url),html=await readFile(new URL('index.html',src),'utf8'),r=JSON.parse(await readFile(new URL('capture.json',src),'utf8')),p=r.publicHostedPhoto;
 assert.equal(p.raw.actualPostgres,true);assert.equal(p.raw.productionWrites,false);assert.equal(p.raw.outward,0);assert.equal(p.raw.checks.actualOwnerUpload,true);assert.equal(p.raw.checks.actualPhotoPersistence,true);assert.equal(p.raw.checks.actualOpenAndDismiss,true);assert.equal(p.raw.checks.anonymousDenied,true);assert.equal(p.raw.publicImageSHA,'003ff4b8c6919aa10442606d66acd4887296b31e5b72b00eabc173d6922b6ced');
 const sections=[...html.matchAll(/<section class="step" data-origin-topic="11-photo" data-guide-mode="desktop"[^>]*>.*?<\/section>/gs)].map(m=>m[0]);assert.equal(sections.length,2);assert.equal(sections.join('').match(/<figure class="desktop">/g).length,4);assert.ok(sections.every(q=>q.includes('Foamtec 官方公開料件 HT5790S-25')&&q.includes('零元不是報價')));
});
