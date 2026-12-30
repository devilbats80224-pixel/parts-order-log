import {createHash} from 'node:crypto';
import {readFile,readdir,lstat,mkdir,writeFile} from 'node:fs/promises';
import {dirname} from 'node:path';
const CAPTURE_NAMES=Object.freeze(["01-library-desktop.png", "01-add-desktop.png", "02-new-desktop.png", "02-order-desktop.png", "02-save-desktop.png", "03-track-desktop.png", "03-received-desktop.png", "01-library-mobile.png", "01-add-mobile.png", "02-new-mobile.png", "02-order-mobile.png", "02-save-mobile.png", "03-track-mobile.png", "03-received-mobile.png", "04-import-desktop.png", "04-preview-desktop.png", "04-export-desktop.png", "04-import-mobile.png", "04-preview-mobile.png", "04-export-mobile.png",...["05-edit-desktop.png", "05-save-edit-desktop.png", "06-note-desktop.png", "06-note-save-desktop.png", "07-remove-desktop.png", "07-restore-open-desktop.png", "07-restore-row-desktop.png", "08-column-desktop.png", "08-column-save-desktop.png", "09-class-desktop.png", "09-class-save-desktop.png", "10-link-desktop.png", "10-link-select-desktop.png", "10-association-desktop.png", "10-association-save-desktop.png", "09-class-remove-desktop.png", "05-edit-mobile.png", "05-save-edit-mobile.png", "06-note-mobile.png", "06-note-save-mobile.png", "07-remove-mobile.png", "07-restore-open-mobile.png", "07-restore-row-mobile.png", "08-column-mobile.png", "08-column-save-mobile.png", "09-class-mobile.png", "09-class-save-mobile.png", "10-link-mobile.png", "10-link-select-mobile.png", "10-association-mobile.png", "10-association-save-mobile.png", "09-class-remove-mobile.png"]]);
const NAMES=Object.freeze(["actual-catalog-result-desktop.png","actual-catalog-mobile.png","02-save-desktop.png","02-save-mobile.png","actual-order-full-desktop.png","actual-order-mobile.png","04-import-desktop.png","04-import-mobile.png","01-add-desktop.png","01-add-mobile.png"]);
const REAUDIT_NAMES=Object.freeze(["02-new-desktop.png","02-new-mobile.png","02-order-desktop.png","02-order-mobile.png","04-export-desktop.png","04-export-mobile.png","08-column-desktop.png","08-column-mobile.png","09-class-desktop.png","09-class-mobile.png"]);
const TRASH_NAMES=Object.freeze(['whole-order-desktop.png','whole-order-mobile.png','order-trash-visible-desktop.png','order-trash-visible-mobile.png','order-trash-purge-audit-desktop.png','order-trash-purge-audit-mobile.png']);
const MEMBER_NAMES=Object.freeze(['member-invite-form-desktop.png','member-invite-form-mobile.png','member-bound-trash-desktop.png','member-bound-trash-mobile.png']);
const CATALOG_TRASH_NAMES=Object.freeze(["catalog-purge-desktop.png","catalog-purge-mobile.png"]);
const POPUP_NAMES=Object.freeze(['material-native-desktop.png','material-mapping-desktop.png','material-mapping-mobile.png','material-preview-button-mobile.png','material-result-desktop.png','material-result-mobile.png']);
const PUBLIC_NAMES=Object.freeze(["public-edit-entry-desktop.png", "public-edit-value-desktop.png", "public-edit-result-desktop.png", "public-note-entry-desktop.png", "public-note-value-desktop.png", "public-note-result-desktop.png", "public-link-entry-desktop.png", "public-link-select-desktop.png", "public-link-result-desktop.png", "public-association-edit-desktop.png", "public-association-result-desktop.png"]);
const PHOTO_NAMES=Object.freeze(["public-photo-entry-desktop.png", "public-photo-select-desktop.png", "public-photo-saved-desktop.png", "public-photo-expanded-desktop.png"]);
const ALL_NAMES=Object.freeze([...NAMES,...REAUDIT_NAMES,...TRASH_NAMES,...MEMBER_NAMES,...CATALOG_TRASH_NAMES,...POPUP_NAMES,...PUBLIC_NAMES,...PHOTO_NAMES]);
export const guideFiles=Object.freeze(['sop/index.html','sop/style.css',...ALL_NAMES.map(n=>'sop/images/'+n)]);
const H=b=>createHash('sha256').update(b).digest('hex');
export function verifyVisualCorrectionReceipt(r){
 const v=r.visualCorrection;if(!v||H(JSON.stringify(v))!=='2b7351d7b03bf4afbb668ec20027ce7cc71041c568bbb63e258b47fdef64b14a')throw Error('Exact actual visual correction receipt mismatch');
 const current=new Map(r.captures.map(q=>[q.name,q])),previous=new Map(v.previous.map(q=>[q.name,q]));
 if(v.current.some(q=>JSON.stringify(current.get(q.name))!==JSON.stringify(q)))throw Error('Actual corrected screenshot receipt mismatch');
 return previous;
}
// The immutable historical receipt is separate from the live A/B CSS pair.
// Compare the exact current CSS with only the desktop search fix removed;
// unrelated later layout changes must be present in both current variants.
export function liveSearchCorrection(css,historicalReceipt){
 verifyVisualCorrectionReceipt(historicalReceipt);
 const fix='@media(min-width:521px){#orders-pane>.tools label:first-child{min-width:195px}}\n';
 if(typeof css!=='string'||css.split(fix).length!==2)throw Error('Expected exactly one current desktop search correction');
 const oldCss=css.replace(fix,'');
 return {oldCss,identity:{historicalSourceCSS:historicalReceipt.visualCorrection.sourceCSS,currentCSS:H(css),currentWithoutSearchFixCSS:H(oldCss)}};
}
export function verifySupplementalReceipt(r){
 const extra=r.extra,keys=['actualEdit','actualBatchNote','actualRemoveRestore','actualColumn','actualClassification','actualAssociation','originalTimeUnchanged','noDuplicate'];
 if(extra?.schema!=='parts-extra-actual-dual-guide-v1'||extra.syntheticOnly!==true||extra.physicalPhone!==false||extra.outwardRequests!==0||extra.errors!==0||JSON.stringify(extra.source)!==JSON.stringify(r.source)||extra.captures?.length!==32||extra.checks?.length!==2||new Set(extra.checks.map(q=>q.mode)).size!==2||!['desktop','mobile'].every(m=>extra.checks.some(q=>q.mode===m&&keys.every(k=>q[k]===true))))throw Error('Exact supplemental synthetic guide receipt missing');
 const previous=verifyVisualCorrectionReceipt(r),allRows=new Map(r.captures.map(q=>[q.name,q]));if(extra.captures.some(q=>JSON.stringify(previous.get(q.name)??allRows.get(q.name))!==JSON.stringify(q))||new Set(extra.captures.map(q=>q.name)).size!==32)throw Error('Supplemental screenshot receipt mismatch');
 return true;
}
export function verifyCurrentGuideReceipt(r){const c=r.currentGuide;if(!c||H(JSON.stringify(c))!=='38ce5b22830f89717aa4a71f5eb4a02e7cd9eb1839916fff4aa91034c94d01e7'||c.actualExistingReadOnly!==true||c.productionWrites!==false)throw Error("Current actual guide receipt mismatch");return c;}
export function verifyIntentReauditReceipt(r){const c=r.intentReaudit;if(!c||H(JSON.stringify(c))!=='726f2636da635436a44f82bce75bb3a38c344dc464ed2e527e58a312713d8364'||c.original.receipt.noInventedPartNumberPriceOrOrder!==true||c.mobileCorrection.receipt.noInventedPartNumberPriceOrOrder!==true||JSON.stringify(c.original.receipt.source)!==JSON.stringify(c.mobileCorrection.receipt.source)||[...c.original.receipt.checks,...c.mobileCorrection.receipt.checks].some(q=>q.writes!==0||q.outward!==0||q.actualBlankPartNumber!==true||q.actualBlankPrice!==true||q.actualNoOrder!==true)||JSON.stringify(c.captures.map(q=>q.name).sort())!==JSON.stringify([...REAUDIT_NAMES].sort()))throw Error('Actual intent re-audit receipt mismatch');return c;}
export function verifyOrderTrashGuideReceipt(r){
 const q=r.orderTrashGuide;
 if(!q||H(JSON.stringify(q))!=='c05e9d802802eceb6b5bb31e0ef7bca8aabcedb4f712a474e6c846ceb4efd808'||q.syntheticOnly!==true||q.physicalPhone!==false||q.productionWrites!==false||JSON.stringify(q.captures.map(v=>v.name))!==JSON.stringify(TRASH_NAMES))throw Error('Exact hosted order trash receipt mismatch');
 for(const v of q.captures){
  const [w,h]=v.dimensions;
  if(!v.frames.length||v.frames.some(([x,y,a,b])=>![x,y,a,b].every(Number.isSafeInteger)||x<0||y<0||a<=0||b<=0||x+a>w||y+b>h))throw Error('Order trash annotation outside captured pixels');
 }
 return q;
}
export function verifyMemberGuideReceipt(r){
 const m=r.memberGuide;
 if(!m||H(JSON.stringify(m))!=='c23f7d8ed12b292b4d1272a36cf0b9bab4a4a6b13051b6afb68f7e84c5bee467'||JSON.stringify(m.captures.map(q=>q.name))!==JSON.stringify(MEMBER_NAMES)||m.sourceCapture.productionWrites!==false||m.sourceCapture.syntheticOnly!==true||m.sourceCapture.actualPostgres!==true||m.sourceCapture.actualBoundIdentity!==true||m.sourceCapture.actualPermissionRevocation!==true||m.sourceCapture.captures.length!==6)throw Error('Exact isolated member guide receipt mismatch');
 const originals=new Map(m.sourceCapture.captures.map(q=>[q.name,q]));
 if(originals.size!==6||originals.get('member-invite-form-desktop.png')?.sha256!==m.dedupeDesktopPermissionExactSHA||originals.get('member-permission-desktop.png')?.sha256!==m.dedupeDesktopPermissionExactSHA)throw Error('Member desktop duplicate capture identity mismatch');
 for(const q of m.captures){const v=originals.get(q.name),[w,h]=q.dimensions;if(!v||q.sha256!==v.sha256||q.bytes!==v.bytes||q.cssWidth!==v.cssWidth||JSON.stringify(q.dimensions)!==JSON.stringify(v.dimensions)||!q.frames.length||q.frames.some(([x,y,a,b])=>![x,y,a,b].every(Number.isFinite)||x<0||y<0||a<=0||b<=0||x+a>w||y+b>h))throw Error('Member guide actual pixel or annotation mismatch');}
 return m;
}
export function verifyDailyGuideReceipt(r){
 const d=r.dailyGuide;if(!d||H(JSON.stringify(d))!=='ae5790c16f0dda2875cddb44edc75f4b8859b7f58de3531bac0dc273b397512c'||d.schema!=='parts-daily-guide-v1'||d.syntheticOnly!==true||d.productionWrites!==false||d.physicalPhone!==false)throw Error('Exact daily workspace guide receipt mismatch');
 const expected=['01-add-desktop.png','01-add-mobile.png','02-new-desktop.png','02-new-mobile.png','08-column-desktop.png','08-column-mobile.png'];if(JSON.stringify(d.captures.map(q=>q.name).sort())!==JSON.stringify(expected))throw Error('Exact daily workspace guide capture names mismatch');
 return d;
}
function frameCSS(prefix,q,i,j){
 const [w,h]=q.dimensions,[x,y,a,b]=q.frames[j],pct=(v,d)=>(100*v/d).toFixed(8)+'%';
 return '.frame-'+prefix+'-'+i+'-'+j+'{left:'+pct(x,w)+';top:'+pct(y,h)+';width:'+pct(a,w)+';height:'+pct(b,h)+'}';
}
export async function guideContents(source,appFiles){
 const info=await lstat(source);if(info.isSymbolicLink()||!info.isDirectory())throw Error('Invalid guide source');
 async function walk(rel=''){const result=[];for(const n of await readdir(new URL(rel,source))){const p=rel+n,st=await lstat(new URL(p,source));if(st.isSymbolicLink())throw Error('Guide symlink denied');if(st.isDirectory())result.push(...await walk(p+'/'));else if(st.isFile())result.push(p);else throw Error('Guide file denied');}return result;}
 const expected=['index.html','style.css','capture.json',...ALL_NAMES.map(n=>'images/'+n)].sort();
 if(JSON.stringify((await walk()).sort())!==JSON.stringify(expected))throw Error('Exact guide source assets missing');
 const r=JSON.parse(await readFile(new URL('capture.json',source),'utf8'));
 if(r.schema!=='parts-illustrated-synthetic-dual-v1'||r.syntheticOnly!==true||r.physicalPhone!==false||r.outwardRequests!==0||r.errors!==0||H(JSON.stringify(r.source))!=='5659068286d3a0f5f3ffdbc5d88529b1d6976dca30db949ecfc2700f3f078367')throw Error('Guide historical capture identity mismatch');
 verifySupplementalReceipt(r);
 // The independent guide authenticates its actual capture receipt; the application
 // separately verifies its own immutable release bytes. A later app change does not
 // retroactively alter the exact historical screen evidence.
 const rows=new Map(r.captures.map(q=>[q.name,q]));if(rows.size!==CAPTURE_NAMES.length||r.captures.length!==CAPTURE_NAMES.length)throw Error('Guide image receipt count mismatch');
 const current=verifyCurrentGuideReceipt(r);const currentRows=new Map(current.captures.map(q=>[q.name,q]));if(currentRows.size!==NAMES.length)throw Error('Current guide image count mismatch');
 const intent=verifyIntentReauditReceipt(r);for(const q of intent.captures)currentRows.set(q.name,q);
 const trash=verifyOrderTrashGuideReceipt(r);for(const q of trash.captures)currentRows.set(q.name,q);
 const member=verifyMemberGuideReceipt(r);for(const q of member.captures)currentRows.set(q.name,q);
 const daily=verifyDailyGuideReceipt(r);for(const q of daily.captures)currentRows.set(q.name,q);
 const catalog=r.catalogTrashGuide;if(H(JSON.stringify(catalog??null))!=="d7ac1168cf7d4dd5ed15131e9dd9b0b8730470eb94ad29fb64f2431c29842f9b"||!catalog.sourceCapture.syntheticOnly||catalog.sourceCapture.productionWrites||!catalog.sourceCapture.actualMasterPurgeAndReload||!catalog.sourceCapture.secondConfirmationCancellationPreserved||!catalog.sourceCapture.orderUnchanged||JSON.stringify(catalog.captures.map(q=>q.name))!==JSON.stringify(CATALOG_TRASH_NAMES))throw Error("Exact catalog recycle receipt mismatch");for(const q of catalog.captures)currentRows.set(q.name,q);
 const popup=r.popupGuide;
 if(!popup||H(JSON.stringify(popup))!=='ff8c5fc3f75c2e7c4f0cf69b00674a3412a6a1bfbc78f6614ce550dc6224c50d'||popup.raw.productionWrites||popup.raw.privateFilesRead||!popup.raw.actualNativeChooser||!popup.raw.actualMappingPreview||JSON.stringify(popup.published.map(q=>q.name))!==JSON.stringify(POPUP_NAMES))throw Error('Exact actual native chooser and mapping receipt mismatch');
 const popupRaw=new Map(popup.raw.captures.map(q=>[q.name,q]));
 if(popupRaw.get('material-mapping-desktop.png').sha256!==popupRaw.get('material-preview-button-desktop.png').sha256)throw Error('Identical desktop mapping and preview receipt mismatch');
 for(const q of popup.published){const original=popupRaw.get(q.name),[w,h]=q.dimensions;if(!original||original.sha256!==q.sha256||original.bytes!==q.bytes||JSON.stringify(original.dimensions)!==JSON.stringify(q.dimensions)||q.frames.some(([x,y,a,b])=>![x,y,a,b].every(Number.isFinite)||x<0||y<0||a<=0||b<=0||x+a>w||y+b>h))throw Error('Actual native and mapping screenshot geometry mismatch');currentRows.set(q.name,q);}
 const supplement=r.publicMissingOperations;
 if(!supplement||H(JSON.stringify(supplement))!=="44fad5e8ce9ba2b5df77242bd2eaadd6f2db642f4852a560d6d7cff6e7549465"||supplement.schema!=="parts-public-manufacturer-isolated-actual-v1"||!supplement.sources[0].checks.actualEdit||!supplement.sources[0].checks.actualNote||!supplement.sources[1].checks.actualAssociation||!supplement.sources[1].checks.noDuplicate||supplement.sources.some(s=>s.noProductionWrites!==true||s.outward!==0||!s.priceZeroNotQuotation||s.originalSourceSHA!==supplement.sources[0].originalSourceSHA)||JSON.stringify(supplement.captures.map(q=>q.name))!==JSON.stringify(PUBLIC_NAMES))throw Error("Exact isolated public part actual operation receipt mismatch");
 const originalPublic=new Map(supplement.sources.flatMap(s=>s.captures).map(q=>[q.name,q]));for(const q of supplement.captures){const original=originalPublic.get(q.name),[w,h]=q.dimensions;if(!original||q.sha256!==original.sha256||q.bytes!==original.bytes||JSON.stringify(q.dimensions)!==JSON.stringify(original.dimensions)||q.frames.some(([x,y,a,b])=>![x,y,a,b].every(Number.isFinite)||x<0||y<0||a<=0||b<=0||x+a>w||y+b>h))throw Error("Public part operation actual geometry mismatch");currentRows.set(q.name,q);}
 const photo=r.publicHostedPhoto;if(!photo||H(JSON.stringify(photo))!=="33e4680fcd17cdd5c91faa5bbe1fa3badca4bca2c11b51c5e1eebf4504418d45"||photo.raw.schema!=="actual-public-part-hosted-photo-v1"||photo.raw.actualPostgres!==true||photo.raw.productionWrites!==false||photo.raw.outward!==0||!Object.values(photo.raw.checks).every(v=>v===true)||JSON.stringify(photo.raw.source)!==JSON.stringify(supplement.sources[0].source)||JSON.stringify(photo.captures.map(q=>q.name))!==JSON.stringify(PHOTO_NAMES))throw Error("Exact actual hosted public manufacturer photo receipt mismatch");const photoRaw=new Map(photo.raw.captures.map(q=>[q.name,q]));for(const q of photo.captures){const original=photoRaw.get(q.name),[w,h]=q.dimensions;if(!original||q.sha256!==original.sha256||q.bytes!==original.bytes||JSON.stringify(q.dimensions)!==JSON.stringify(original.dimensions)||q.frames.some(([x,y,a,b])=>![x,y,a,b].every(Number.isFinite)||x<0||y<0||a<=0||b<=0||x+a>w||y+b>h))throw Error("Actual hosted public photo geometry mismatch");currentRows.set(q.name,q);}
 const files=new Map();for(const name of guideFiles){const b=await readFile(new URL(name.slice(4),source));if(name.endsWith('.png')){const q=currentRows.get(name.split('/').at(-1)),dim=q?.dimensions;if(!q||q.bytes!==b.length||q.sha256!==H(b)||b.subarray(0,8).toString('hex')!=='89504e470d0a1a0a'||b.readUInt32BE(16)!==dim[0]||b.readUInt32BE(20)!==dim[1]||JSON.stringify(q.dimensions)!==JSON.stringify(dim))throw Error('Guide screenshot mismatch: '+name);}files.set(name,b);}
 const html=files.get('sop/index.html').toString();if(!html.includes('data-guide-state="verified-actual-existing-template"')||JSON.stringify([...html.matchAll(/<img[^>]+src="images\/([^"]+)"/g)].map(m=>m[1]).sort())!==JSON.stringify([...ALL_NAMES].sort()))throw Error('Guide HTML image refs mismatch');
 if((html.match(/class="operation-context/g)||[] ).length!==53||(html.match(/<figcaption>手機操作：/g)||[] ).length!==19||html.includes('iPhone 操作')||/<a[^>]+href="images\//u.test(html)||(html.match(/class="actual-red-frame /g)||[]).length!==58)throw Error('Readable desktop crop and mobile heading required');
 const css=files.get('sop/style.css').toString();
 for(const [i,q] of photo.captures.entries())for(const j of q.frames.keys())if(!css.includes(frameCSS("photo",q,i,j)))throw Error("Actual public photo annotation mismatch");
 for(const [i,q] of supplement.captures.entries())for(const j of q.frames.keys())if(!css.includes(frameCSS("public",q,i,j)))throw Error("Actual public part operation annotation mismatch");
 for(const [i,q] of popup.published.entries())for(const j of q.frames.keys())if(!css.includes(frameCSS('popup',q,i,j)))throw Error('Actual picker or mapping annotation geometry mismatch');
 for(const [i,q] of catalog.captures.entries())for(const j of q.frames.keys())if(!css.includes(frameCSS("catalog-trash",q,i,j)))throw Error("Catalog trash annotation geometry mismatch");
 for(const [i,q] of trash.captures.entries())for(const j of q.frames.keys())if(!css.includes(frameCSS('trash',q,i,j)))throw Error('Order trash annotation geometry mismatch');
 for(const [i,q] of member.captures.entries())for(const j of q.frames.keys())if(!css.includes(frameCSS('member',q,i,j)))throw Error('Member annotation geometry mismatch');
 return files;
}
export async function buildIllustratedGuide(source,output,appFiles){
 const files=await guideContents(source,appFiles);
 const root=new URL('sop/',output);await mkdir(root,{recursive:true});
 const ensure=async p=>{const st=await lstat(p);if(st.isSymbolicLink()||!st.isDirectory())throw Error('Guide destination path denied');};
 await ensure(root);const assets=new URL('images/',root);await mkdir(assets,{recursive:true});await ensure(assets);
 const existing=await readdir(root),images=await readdir(assets);
 if(existing.some(n=>!['index.html','style.css','images'].includes(n))||images.some(n=>!ALL_NAMES.includes(n)))throw Error('Unexpected guide output asset');
 for(const [name,b] of files){const target=new URL(name,output),st=await lstat(target).catch(e=>{if(e.code==='ENOENT')return null;throw e;});if(st&&(st.isSymbolicLink()||!st.isFile()))throw Error('Guide output path denied');await writeFile(target,b);if(!(await readFile(target)).equals(b))throw Error('Guide package readback mismatch');}
 return files.size;
}
