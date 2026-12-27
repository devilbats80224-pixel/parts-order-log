import assert from 'node:assert/strict';
import {webkit} from 'playwright';
import {app} from '../server.mjs';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
const out=process.env.SOP_CAPTURE_DIR;assert.ok(out);await mkdir(out,{recursive:true});
const H=b=>createHash('sha256').update(b).digest('hex');
const receipt=JSON.parse(await readFile('illustrated-sop/capture.json','utf8')).currentGuide;
const server=app(':memory:');await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;let browser,ctx;
const captures=[];let outward=0;const errors=[];
try{
 browser=await webkit.launch();ctx=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1,serviceWorkers:'block'});
 await ctx.route(/^https?:/,route=>{if(route.request().url().startsWith(origin+'/'))return route.continue();outward++;return route.abort()});
 const p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.name));await p.goto(origin+'/sop/index.html',{waitUntil:'load'});
 async function frame(img,edge,name) {
  const pixel=await img.evaluate(async(i,edge)=>{await i.decode();const initial=i.getBoundingClientRect();window.scrollTo(0,window.scrollY+initial.top+(edge==='bottom'?initial.height-innerHeight+16:-48));await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));const b=i.getBoundingClientRect();const c=document.createElement('canvas');c.width=8;c.height=8;const x=c.getContext('2d');x.drawImage(i,0,0,8,8);return {natural:[i.naturalWidth,i.naturalHeight],visible:[b.x,b.y,b.width,b.height],decodedColorSamples:new Set(Array.from(x.getImageData(0,0,8,8).data)).size,viewport:[innerWidth,innerHeight]}},edge);
  assert.ok(pixel.decodedColorSamples>5&&pixel.visible[1]<pixel.viewport[1]&&pixel.visible[1]+pixel.visible[3]>0);
  const shot=await p.screenshot({scale:'css',animations:'disabled'});await writeFile(join(out,name+'.png'),shot,{flag:'wx'});captures.push({name:name+'.png',sha256:H(shot),bytes:shot.length,pixel});
 }
 const all=await p.locator('.operation-context img').all();assert.equal(all.length,10);
 for(const [i,q] of receipt.captures.entries()){
  const img=p.locator('img[src="images/'+q.name+'"]');assert.equal(await img.count(),1);const now=await img.evaluate(async i=>{await i.decode();return [i.naturalWidth,i.naturalHeight]});assert.deepEqual(now,q.dimensions);
  if(q.name.includes('-mobile')) {await frame(img,'top','mobile-'+i+'-top');if(q.captureKind==='current-site-read-only')await frame(img,'bottom','mobile-'+i+'-bottom');}
  else if(q.captureKind==='current-site-read-only')await frame(img,'top','desktop-'+i+'-in-mobile');
 }
 assert.equal(outward,0);assert.deepEqual(errors,[]);
 await writeFile(join(out,'capture.json'),JSON.stringify({schema:'parts-webkit-current-viewport-v1',source:receipt.source,candidate:process.env.GITHUB_SHA,narrowWebKit:true,physicalPhone:false,productionWrites:false,outward,errors,captures},null,2)+'\n');
}finally{await ctx?.close();await browser?.close();await new Promise(r=>server.close(r))}
