import {createHash} from 'node:crypto';
import {readFile,readdir,lstat,mkdir,writeFile} from 'node:fs/promises';
import {dirname} from 'node:path';
const NAMES=Object.freeze(["01-library-desktop.png", "01-add-desktop.png", "02-new-desktop.png", "02-order-desktop.png", "02-save-desktop.png", "03-track-desktop.png", "03-received-desktop.png", "01-library-mobile.png", "01-add-mobile.png", "02-new-mobile.png", "02-order-mobile.png", "02-save-mobile.png", "03-track-mobile.png", "03-received-mobile.png", "04-import-desktop.png", "04-preview-desktop.png", "04-export-desktop.png", "04-import-mobile.png", "04-preview-mobile.png", "04-export-mobile.png"]);
export const guideFiles=Object.freeze(['sop/index.html','sop/style.css',...NAMES.map(n=>'sop/images/'+n)]);
const H=b=>createHash('sha256').update(b).digest('hex');
export async function guideContents(source,appFiles){
 const info=await lstat(source);if(info.isSymbolicLink()||!info.isDirectory())throw Error('Invalid guide source');
 async function walk(rel=''){const result=[];for(const n of await readdir(new URL(rel,source))){const p=rel+n,st=await lstat(new URL(p,source));if(st.isSymbolicLink())throw Error('Guide symlink denied');if(st.isDirectory())result.push(...await walk(p+'/'));else if(st.isFile())result.push(p);else throw Error('Guide file denied');}return result;}
 const expected=['index.html','style.css','capture.json',...NAMES.map(n=>'images/'+n)].sort();
 if(JSON.stringify((await walk()).sort())!==JSON.stringify(expected))throw Error('Exact guide source assets missing');
 const r=JSON.parse(await readFile(new URL('capture.json',source),'utf8'));
 if(r.schema!=='parts-illustrated-synthetic-dual-v1'||r.syntheticOnly!==true||r.physicalPhone!==false||r.outwardRequests!==0||r.errors!==0||r.source.index!==H(appFiles.get('index.html'))||r.source.app!==H(appFiles.get('app.mjs'))||r.source.model!==H(appFiles.get('model.mjs')))throw Error('Guide source or capture identity mismatch');
 const rows=new Map(r.captures.map(q=>[q.name,q]));if(rows.size!==NAMES.length||r.captures.length!==NAMES.length)throw Error('Guide image receipt count mismatch');
 const files=new Map();for(const name of guideFiles){const b=await readFile(new URL(name.slice(4),source));if(name.endsWith('.png')){const q=rows.get(name.split('/').at(-1)),dim=name.endsWith('-mobile.png')?[390,664]:[1280,840];if(!q||q.bytes!==b.length||q.sha256!==H(b)||b.subarray(0,8).toString('hex')!=='89504e470d0a1a0a'||b.readUInt32BE(16)!==dim[0]||b.readUInt32BE(20)!==dim[1]||JSON.stringify(q.dimensions)!==JSON.stringify(dim))throw Error('Guide screenshot mismatch: '+name);}files.set(name,b);}
 const html=files.get('sop/index.html').toString();if(!html.includes('data-guide-state="verified-synthetic-screenshots"')||JSON.stringify([...html.matchAll(/<img[^>]+src="images\/([^"]+)"/g)].map(m=>m[1]).sort())!==JSON.stringify([...NAMES].sort()))throw Error('Guide HTML image refs mismatch');
 if((html.match(/class="focus"/g)||[]).length!==10||(html.match(/<figcaption>手機操作：/g)||[]).length!==10||html.includes('iPhone 操作'))throw Error('Readable desktop crop and mobile heading required');
 return files;
}
export async function buildIllustratedGuide(source,output,appFiles){
 const files=await guideContents(source,appFiles);
 const root=new URL('sop/',output);await mkdir(root,{recursive:true});
 const ensure=async p=>{const st=await lstat(p);if(st.isSymbolicLink()||!st.isDirectory())throw Error('Guide destination path denied');};
 await ensure(root);const assets=new URL('images/',root);await mkdir(assets,{recursive:true});await ensure(assets);
 const existing=await readdir(root),images=await readdir(assets);
 if(existing.some(n=>!['index.html','style.css','images'].includes(n))||images.some(n=>!NAMES.includes(n)))throw Error('Unexpected guide output asset');
 for(const [name,b] of files){const target=new URL(name,output),st=await lstat(target).catch(e=>{if(e.code==='ENOENT')return null;throw e;});if(st&&(st.isSymbolicLink()||!st.isFile()))throw Error('Guide output path denied');await writeFile(target,b);if(!(await readFile(target)).equals(b))throw Error('Guide package readback mismatch');}
 return files.size;
}
