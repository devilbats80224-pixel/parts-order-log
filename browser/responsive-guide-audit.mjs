import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {app} from '../server.mjs';
import {workbookFixture} from './material-fixture.mjs';
import {mkdir,readdir,writeFile,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {unzlibSync} from 'fflate';
import {verifyHighDPRGuidePatches} from './guide-pixel-proof.mjs';
const out=process.env.SOP_CAPTURE_DIR;if(!out)throw Error('Specify hosted capture directory');await mkdir(out,{recursive:true});assert.deepEqual(await readdir(out),[]);
const H=b=>createHash('sha256').update(b).digest('hex'),captures=[],source={index:H(await readFile('public/index.html')),app:H(await readFile('public/app.mjs')),model:H(await readFile('public/model.mjs'))};
const fullGuideReceipt=JSON.parse(await readFile('illustrated-sop/capture.json','utf8'));const independentlyCapturedMemberImages=new Set(fullGuideReceipt.memberGuide.captures.map(q=>'images/'+q.name));const guideReceipt={captures:[...new Map([...fullGuideReceipt.currentGuide.captures,...fullGuideReceipt.intentReaudit.captures,...fullGuideReceipt.orderTrashGuide.captures,...fullGuideReceipt.memberGuide.captures,...fullGuideReceipt.dailyGuide.captures,...fullGuideReceipt.catalogTrashGuide.captures,...fullGuideReceipt.popupGuide.published,...fullGuideReceipt.publicMissingOperations.captures,...fullGuideReceipt.publicHostedPhoto.captures].map(q=>[q.name,q])).values()]};// The old offscreen locator screenshot could return blank WebKit image regions despite complete/natural dimensions.
// Verify actual viewport screenshot pixels against stable flat pixels from the decoded current img.
function screenshotPixels(png){
 assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');const w=png.readUInt32BE(16),h=png.readUInt32BE(20),type=png[25],bpp=type===6?4:3;assert.ok(png[24]===8&&(type===2||type===6)&&png[28]===0&&w<=1920&&h<=1200);
 const chunks=[];for(let pos=8;pos+12<=png.length;){const n=png.readUInt32BE(pos),kind=png.toString('ascii',pos+4,pos+8);assert.ok(pos+n+12<=png.length);if(kind==='IDAT')chunks.push(png.subarray(pos+8,pos+8+n));pos+=n+12;if(kind==='IEND')break;}
 const raw=unzlibSync(Buffer.concat(chunks)),stride=w*bpp;assert.equal(raw.length,h*(stride+1));const data=new Uint8Array(h*stride);
 function paeth(a,b,c){const p=a+b-c,pa=Math.abs(p-a),pb=Math.abs(p-b),pc=Math.abs(p-c);return pa<=pb&&pa<=pc?a:pb<=pc?b:c;}
 for(let y=0;y<h;y++){const off=y*stride,src=y*(stride+1),f=raw[src];assert.ok(f<=4);for(let x=0;x<stride;x++){const a=x>=bpp?data[off+x-bpp]:0,b=y?data[off+x-stride]:0,c=y&&x>=bpp?data[off+x-stride-bpp]:0;data[off+x]=(raw[src+1+x]+(f===1?a:f===2?b:f===3?Math.floor((a+b)/2):f===4?paeth(a,b,c):0))&255;}}
 return {w,h,rgb:(x,y)=>Array.from(data.subarray((y*w+x)*bpp,(y*w+x)*bpp+3))};
}
// For device-pixel source PNGs, Canvas and the browser image compositor
// use different downsampling. Render an independent exact-source <img>
// at the very same layout geometry; compare its compositor pixels with
// the BEFORE screenshot of the ordinary guide. The reference is removed
// immediately and is never the retained guide screenshot.
async function sameCompositorReference(p,img,witness){
 const referenceBounds=await img.evaluate(async i=>{
  const clone=i.cloneNode(false);clone.id='guide-exact-source-reference';
  Object.assign(clone.style,{position:'absolute',left:'0',top:'0',width:'100%',height:'auto',zIndex:'2147483647',pointerEvents:'none'});
  i.parentElement.append(clone);await clone.decode();
  await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
  const b=clone.getBoundingClientRect();return [b.x,b.y,b.width,b.height];
 });
 let reference;
 try{
  assert.ok(referenceBounds.every((v,j)=>Math.abs(v-witness.bounds[j])<=.05),'Independent exact-source display geometry changed');
  reference=screenshotPixels(await p.screenshot({scale:'css',animations:'disabled'}));
 }finally{await p.evaluate(()=>document.getElementById('guide-exact-source-reference')?.remove());}
 assert.deepEqual([reference.w,reference.h],[witness.w,witness.h]);
 const [left,top,width,height]=witness.bounds,size=12,tiles=[];
 for(let y=Math.max(8,Math.ceil(top+8));y+size<=Math.min(reference.h-8,top+height-8);y+=size)for(let x=Math.max(8,Math.ceil(left+8));x+size<=Math.min(reference.w-8,left+width-8);x+=size){
  if(witness.labels.some(([l,t,r,b])=>x<=r+3&&x+size>=l-3&&y<=b+3&&y+size>=t-3))continue;
  if(witness.frames.some(([l,t,r,b])=>((x<=l+5&&x+size>=l-5||x<=r+5&&x+size>=r-5)&&y<=b+5&&y+size>=t-5)||((y<=t+5&&y+size>=t-5||y<=b+5&&y+size>=b-5)&&x<=r+5&&x+size>=l-5)))continue;
  let ink=0,min=255,max=0;const rgb=[];
  for(let yy=y;yy<y+size;yy++)for(let xx=x;xx<x+size;xx++){const v=reference.rgb(xx,yy);rgb.push(...v);if(v.some((c,j)=>Math.abs(c-witness.blank[j])>=24))ink++;const avg=(v[0]+v[1]+v[2])/3;min=Math.min(min,avg);max=Math.max(max,avg);}
  if(ink>=30&&max-min>=35)tiles.push({x,y,width:size,height:size,rgb});
 }
 return tiles.length<=64?tiles:Array.from({length:64},(_,n)=>tiles[Math.floor(n*tiles.length/64)]);
}
async function actualViewportImage(p,img){
 const witness=await img.evaluate(async i=>{
  await i.decode();const start=i.getBoundingClientRect();scrollTo(0,scrollY+start.top-48);await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));const b=i.getBoundingClientRect(),w=innerWidth,h=innerHeight,c=document.createElement('canvas');c.width=w;c.height=h;const ctx=c.getContext('2d');ctx.drawImage(i,b.x,b.y,b.width,b.height);const d=ctx.getImageData(0,0,w,h).data;const blank=getComputedStyle(i).backgroundColor.match(/\d+/g)?.map(Number);if(!blank||blank.length!==3)throw Error('Guide image background must be opaque RGB');
  const frames=[...i.parentElement.querySelectorAll('.actual-red-frame')].map(e=>e.getBoundingClientRect());const labels=[...i.parentElement.querySelectorAll('.sop-step-label')].map(e=>e.getBoundingClientRect());
  const scan=step=>{const samples=[];for(let y=Math.max(8,Math.ceil(b.y+8));y<Math.min(h-8,b.bottom-8);y+=step){for(let x=Math.max(8,Math.ceil(b.x+8));x<Math.min(w-8,b.right-8);x+=step){if(labels.some(f=>x>=f.left-3&&x<=f.right+3&&y>=f.top-3&&y<=f.bottom+3))continue;if(frames.some(f=>(Math.abs(x-f.left)<5||Math.abs(x-f.right)<5)&&y>=f.top-5&&y<=f.bottom+5||(Math.abs(y-f.top)<5||Math.abs(y-f.bottom)<5)&&x>=f.left-5&&x<=f.right+5))continue;const at=(xx,yy)=>(yy*w+xx)*4;const k=at(x,y),rgb=[d[k],d[k+1],d[k+2]];if(d[k+3]!==255||!rgb.some((v,j)=>Math.abs(v-blank[j])>=24))continue;let stable=true;for(const [xx,yy] of [[x-2,y],[x+2,y],[x,y-2],[x,y+2]]){const t=at(xx,yy);if(d[t+3]!==255||rgb.some((v,j)=>Math.abs(v-d[t+j])>2))stable=false;}if(stable)samples.push({x,y,rgb});}}return samples;};
  // Captured iPhone WebKit uses device pixels (3x). When a four-pixel
  // lattice misses narrow stable strokes after display downsampling, scan
  // every pixel with the SAME stability, ink and actual comparison gates.
  let samples=scan(4);const coarseCount=samples.length;
  if(coarseCount<8&&i.naturalWidth/Number(i.dataset.cssWidth)>=2)samples=scan(1);
  const sampleCount=samples.length;const selected=sampleCount<=256?samples:Array.from({length:256},(_,n)=>samples[Math.floor(n*sampleCount/256)]);
  const highDPR=i.naturalWidth/Number(i.dataset.cssWidth)>=2;
  return {samples:selected,sampleCount,coarseCount,highDPR,w,h,source:i.getAttribute("src"),bounds:[b.x,b.y,b.width,b.height],blank,frames:frames.map(f=>[f.left,f.top,f.right,f.bottom]),labels:labels.map(f=>[f.left,f.top,f.right,f.bottom])};
 });
 const png=await p.screenshot({scale:'css',animations:'disabled'}),actual=screenshotPixels(png);assert.deepEqual([actual.w,actual.h],[witness.w,witness.h]);const matches=witness.samples.filter(q=>actual.rgb(q.x,q.y).every((v,j)=>Math.abs(v-q.rgb[j])<=8));
 const flatProof=witness.samples.length>=8&&matches.length>=8&&matches.length/witness.samples.length>=.9;
 if((witness.highDPR||independentlyCapturedMemberImages.has(witness.source))&&!flatProof){const patches=await sameCompositorReference(p,img,witness);assert.throws(()=>verifyHighDPRGuidePatches(patches,{rgb:()=>witness.blank},witness.blank,witness.source),/absent\/drifted/);const proof=verifyHighDPRGuidePatches(patches,actual,witness.blank,witness.source);if(witness.samples.length>=8)assert.ok(matches.length>=8,'High-DPR flat ink witness also needs eight exact matched positions');console.log(JSON.stringify({source:witness.source,exactCompositorPatchProof:proof,flatInkMatched:matches.length,flatInkSamples:witness.sampleCount}));}
 else{assert.ok(witness.samples.length>=8,'decoded source must contain visible stable nonblank pixels: '+JSON.stringify({source:witness.source,bounds:witness.bounds,sourceSamples:witness.sampleCount,coarseSamples:witness.coarseCount,blank:witness.blank}));assert.ok(matches.length>=8&&matches.length/witness.samples.length>=.9,'Actual viewport image pixels absent/drifted: '+witness.source+' '+matches.length+'/'+witness.samples.length+' source '+witness.sampleCount);}
 return png;
}
const responsive=[];for(const [mode,engine,width] of [[chromium,'chromium'],[webkit,'webkit']].flatMap(([b,n])=>[320,375,390,430].map(w=>[n+'-'+w,b,w]))){
 const server=app(':memory:');await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
 let browser,context;
 try{browser=await engine.launch();context=await browser.newContext({viewport:{width,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1,serviceWorkers:'block',acceptDownloads:true});
 let outward=0;const errors=[];await context.route(/^https?:/,r=>{if(r.request().url().startsWith(origin+'/'))return r.continue();outward++;return r.abort();});
 const p=await context.newPage();p.on('pageerror',e=>errors.push(e.name));await p.goto(origin);
 async function shot(file,target,label){
  // No duplicate action capture: assert actual control remains visible/tappable.
  await target.scrollIntoViewIfNeeded();const b=await target.boundingBox(),v=p.viewportSize();assert.ok(b&&v&&b.x>=-1&&b.x+b.width<=v.width+2&&b.y>=-1&&b.y+b.height<=v.height+2,mode+' control '+file+' '+JSON.stringify(b));
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),v.width,mode+' page overflow '+file);

 }
 await p.getByRole('button',{name:'料號庫',exact:true}).click();await p.locator('#part-search').fill('DEMO-T-101');await p.locator('#parts [data-part-id]').filter({hasText:'清潔墊（示範）'}).waitFor();
 await shot('01-library',p.locator('#part-search'),'① 查料號');await shot('01-add',p.locator('#part-button'),'① 新增料件');
 await p.getByRole('button',{name:'訂單追蹤',exact:true}).click();await shot('02-new',p.locator('#new-top'),'② 新增訂單');await p.locator('#new-top').click();
 const row=p.locator('[data-row="0"]');await row.getByLabel('機型',{exact:true}).fill('教學示範機型');await row.getByLabel('料號',{exact:true}).fill('DEMO-T-101');await row.getByText('清潔墊（示範） · NT$ 125.00').waitFor();await row.getByLabel('數量').fill('3');await row.getByText('這筆小計：NT$ 375.00').waitFor();await p.evaluate(()=>document.activeElement?.blur());
 await shot('02-order',row.getByLabel('料號',{exact:true}),'② 料號帶入');const save=p.getByRole('button',{name:'儲存訂單'});await shot('02-save',save,'② 儲存訂單');await save.click();await p.getByText('已新增 1 筆訂單。').waitFor();
 const order=p.locator('#orders tbody tr').filter({hasText:'清潔墊（示範）'});await order.waitFor();await p.getByLabel('搜尋訂單').fill('DEMO-T-101');await shot('03-track',p.getByLabel('搜尋訂單'),'③ 搜尋訂單');
 const arrived=order.getByRole('checkbox',{name:'已到料'});await shot('03-received',arrived,'③ 已到料');await arrived.check();await order.and(p.locator('.received')).waitFor();await p.getByLabel('搜尋訂單').fill('');
 await p.getByRole('button',{name:'匯入領料單 Excel'}).click();const file=p.locator('#editor[open] #material-file');await file.waitFor();await shot('04-import',file,'④ 選擇 Excel');await file.setInputFiles({name:'synthetic-material.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:workbookFixture()});await p.getByLabel('工作表').selectOption('1');const preview=p.getByRole('button',{name:'預覽帶入內容'});await shot('04-preview',preview,'④ 預覽欄位');await preview.click();await p.locator('[data-material-row="0"]').waitFor();
 // Guide does not apply ambiguous matching or overwrite existing orders.
 await p.keyboard.press('Escape');if(await p.locator('#editor[open]').isVisible()){const cancel=p.getByRole('button',{name:'取消',exact:true});if(await cancel.count()===1)await cancel.click();}
 await p.locator('#editor[open]').waitFor({state:'hidden'});await p.getByRole('button',{name:'匯出訂單 Excel'}).click();const dl=p.locator('#order-export-download');await shot('04-export',dl,'④ 下載 Excel');const [download]=await Promise.all([p.waitForEvent('download'),dl.click()]);assert.ok(download.suggestedFilename().endsWith('.xlsx'));const bytes=await readFile(await download.path());assert.ok(bytes.length>400);await download.delete();
 assert.equal(outward,0);assert.deepEqual(errors,[]);
 await p.goto(origin+'/sop/index.html');for(const device of ['desktop','mobile']){await p.locator('.'+device+'-mode-link').click();assert.equal(await p.locator('.mode-'+device).isVisible(),true);assert.equal(await p.locator('.mode-'+(device==='desktop'?'mobile':'desktop')).isVisible(),false);const rows=await p.locator('.mode-'+device+' figure .operation-context').all();assert.equal(rows.length,device==='desktop'?34:19);assert.equal(await p.locator('.mobile figcaption').filter({hasText:'手機操作：'}).count(),19);
 const steps=await p.locator('.mode-'+device+' figure').evaluateAll(fs=>{let labels=0;const errors=[],overlap=(a,b)=>a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top;for(const f of fs){const i=f.querySelector('img');if(!i)continue;const r=i.getBoundingClientRect(),tags=[...f.querySelectorAll('.sop-step-label')],frames=[...f.querySelectorAll('.actual-red-frame')].map(e=>e.getBoundingClientRect());if(!tags.length||!f.querySelector('.sop-picture-instruction'))errors.push(i.src+' no per-image action');for(const t of tags){labels++;const b=t.getBoundingClientRect();if(b.left<r.left-1||b.top<r.top-1||b.right>r.right+1||b.bottom>r.bottom+1||t.scrollWidth>t.clientWidth+1||frames.some(a=>overlap(a,b))||tags.some(x=>x!==t&&overlap(x.getBoundingClientRect(),b)))errors.push(i.src+' '+t.textContent+' obscures a marked control or clips');}}return {labels,errors};});assert.equal(await p.locator('.sop-step-label').count(),74);assert.equal(steps.labels,await p.locator('.mode-'+device+' .sop-step-label').count());assert.deepEqual(steps.errors,[]);
 for(const q of guideReceipt.captures){const context=p.locator('.operation-context').filter({has:p.locator('img[src="images/'+q.name+'"]')});assert.equal(await context.count(),1);if(!await context.isVisible())continue;const observed=await context.evaluate(async el=>{const i=el.querySelector('img');await i.decode();const r=i.getBoundingClientRect();return {width:Number(i.dataset.cssWidth),natural:[i.naturalWidth,i.naturalHeight],frames:[...el.querySelectorAll('.actual-red-frame')].map(e=>{const b=e.getBoundingClientRect();return [(b.x-r.x)/r.width*i.naturalWidth,(b.y-r.y)/r.height*i.naturalHeight,b.width/r.width*i.naturalWidth,b.height/r.height*i.naturalHeight]}),display:[r.width,r.height]}});assert.equal(observed.width,q.cssWidth);assert.deepEqual(observed.natural,q.dimensions);assert.equal(observed.frames.length,q.frames.length);for(let j=0;j<q.frames.length;j++)for(let k=0;k<4;k++)assert.ok(Math.abs(observed.frames[j][k]-q.frames[j][k])<=1.5*q.dimensions[k%2]/observed.display[k%2],mode+' actual frame '+q.name);}
 for(const [i,row] of rows.entries()){await row.scrollIntoViewIfNeeded();const q=await row.evaluate(el=>{const i=el.querySelector('img'),b=el.getBoundingClientRect(),r=i.getBoundingClientRect();return {width:b.width,height:b.height,ratio:r.width/r.height,expected:i.naturalWidth/i.naturalHeight,loaded:i.complete&&i.naturalWidth>0}});assert.ok(q.loaded&&q.width>=width-60&&q.height>100&&Math.abs(q.ratio-q.expected)<.02,mode+' full guide context '+i+' '+JSON.stringify(q));if(width===390&&device==='mobile'&&process.env.SOP_CAPTURE_VISUAL==="1"){const img=row.locator('img');if(await img.count()===0)continue;const png=await actualViewportImage(p,img),file=mode+'-context-'+i+'.png';await writeFile(join(out,file),png);captures.push({name:file,sha256:H(png),bytes:png.length,actualViewportPixels:true});}}
 if(width===390&&device==='mobile'&&process.env.SOP_CAPTURE_VISUAL==='1'){const img=p.locator('.mobile-picker-followthrough img');const png=await actualViewportImage(p,img);const filename=mode+'-mobile-mapping-followthrough.png';await writeFile(join(out,filename),png);captures.push({name:filename,sha256:H(png),bytes:png.length});}
 for(const img of await p.locator('.mode-'+device+' .mobile .operation-context img').all()){const q=await img.evaluate(i=>({ready:i.complete&&i.naturalWidth>0,ratio:i.getBoundingClientRect().width/i.getBoundingClientRect().height,expected:i.naturalWidth/i.naturalHeight,scale:i.getBoundingClientRect().width/Number(i.dataset.cssWidth)}));assert.ok(q.ready&&Math.abs(q.ratio-q.expected)<.02&&q.scale>=.65);}assert.equal(await p.locator('a[href^="images/"]').count(),0);
 if(width===430&&device==='desktop'&&process.env.SOP_CAPTURE_VISUAL==='1'){const dp=await browser.newPage({viewport:{width:1280,height:900}});try{await dp.goto(origin+'/sop/index.html');const pairs=await dp.locator('.mode-desktop figure.desktop').all();assert.equal(pairs.length,guideReceipt.captures.filter(q=>q.name.endsWith("-desktop.png")).length);const native=dp.locator('.native-picker-only img');await native.scrollIntoViewIfNeeded();const nativePng=await actualViewportImage(dp,native);await writeFile(join(out,mode+'-desktop-native-selection.png'),nativePng);captures.push({name:mode+'-desktop-native-selection.png',sha256:H(nativePng),bytes:nativePng.length});for(const [i,pair] of pairs.entries()){const img=pair.locator('img');const q=await img.evaluate(i=>({ready:i.complete&&i.naturalWidth>0,scale:i.getBoundingClientRect().width/Number(i.dataset.cssWidth),ratio:i.getBoundingClientRect().width/i.getBoundingClientRect().height,expected:i.naturalWidth/i.naturalHeight}));assert.ok(q.ready&&q.scale>=.55&&Math.abs(q.ratio-q.expected)<.02);const png=await pair.screenshot({scale:'css'}),file=mode+'-desktop-context-'+i+'.png';await writeFile(join(out,file),png);captures.push({name:file,sha256:H(png),bytes:png.length});}}finally{await dp.close();}}
 assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),width,mode+' guide overflow');const link=p.locator('.mode-'+device+' .toc a').first();await link.click();await p.reload();assert.equal(await p.locator('.mode-'+device).isVisible(),true);responsive.push({mode,width,device,actualOrder:true,actualArrival:true,actualExcel:true,guide:true,outward});}

 }finally{await context?.close();await browser?.close();await new Promise(r=>server.close(r));}
}
await writeFile(join(out,'capture.json'),JSON.stringify({schema:'parts-guide-dual-synthetic-v1',source,commit:process.env.GITHUB_SHA,syntheticOnly:true,physicalPhone:false,outwardRequests:0,errors:0,captureScope:'actual-mobile-app-and-guide',responsive,captures},null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({actualCaptured:captures.length,syntheticOnly:true,outwardRequests:0,errors:0}));
