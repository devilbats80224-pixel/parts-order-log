import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {guideFiles} from './scripts/illustrated-sop.mjs';
import {launchFiles} from './scripts/launch-icons.mjs';
const guideAllowed=new Set(guideFiles);
export const siteFiles=['index.html','app.mjs','model.mjs','sharing.mjs','release-client.mjs','part-photo-input.mjs','style.css',
 'material-import.mjs','material-ui.mjs','catalog-import.mjs','catalog-import-ui.mjs','order-export.mjs','xlsx-reader.mjs','vendor/fflate.mjs',...launchFiles];
const allowed=new Set([...siteFiles,'_release.json']);
export const defaultSiteRoot=new URL('./dist/',import.meta.url);
export async function sendWebAsset(req,res,pathname,root=defaultSiteRoot,{fallback=false}={}){
 if(!['GET','HEAD'].includes(req.method))return false;
 const path=pathname==='/'?'index.html':pathname.slice(1);
 const scoped=/^_build\/[0-9a-f]{64}\/(.+)$/.exec(path);
 if(scoped?!allowed.has(scoped[1])||['index.html','_release.json',...launchFiles].includes(scoped[1]):!allowed.has(path)&&!guideAllowed.has(path))return false;
 let body;
 try{body=await readFile(new URL(path,root));}
 catch(err){
  if(err.code!=='ENOENT')throw err;
  if(!fallback||scoped||path==='_release.json'||guideAllowed.has(path))return false;
  try{body=await readFile(new URL('./public/'+path,import.meta.url));}
  catch(err){if(err.code==='ENOENT')return false;throw err;}
 }
 const type=path.endsWith('.png')?'image/png':path.endsWith('.mjs')?'text/javascript':path.endsWith('.css')?'text/css':path.endsWith('.webmanifest')?'application/manifest+json':path.endsWith('.json')?'application/json':'text/html';
 const tag='"'+createHash('sha256').update(body).digest('hex')+'"';
 const headers={'content-type':type+(type==='image/png'?'':'; charset=utf-8'),etag:tag,
  'cache-control':scoped?'public, max-age=31536000, immutable':'no-store'};
 if(scoped&&req.headers['if-none-match']===tag){res.writeHead(304,headers);res.end();return true;}
 res.writeHead(200,headers);res.end(req.method==='HEAD'?undefined:body);return true;
}
