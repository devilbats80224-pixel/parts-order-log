import {createHash} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {siteFiles} from '../static-web.mjs';
import {launchFiles,launchHead,verifyLaunchAssets} from './launch-icons.mjs';
import {dirname} from 'node:path';
export async function buildWebRelease(files,output){
 verifyLaunchAssets(files);
 const hash=createHash('sha256');
 for(const name of siteFiles){
  const body=files.get(name); if(!Buffer.isBuffer(body))throw Error('Missing release asset '+name);
  hash.update(JSON.stringify([name,body.byteLength])+'\n').update(body);
 }
 const version=hash.digest('hex'),scope='/_build/'+version+'/';
 let html=files.get('index.html').toString('utf8');
 for(const [attr,name] of [['src','app.mjs'],['href','style.css']]){
  const old=`${attr}="/${name}"`;
  if(html.split(old).length!==2)throw Error('Missing exact release entry '+name);
  html=html.replace(old,`${attr}="${scope}${name}"`);
 }
 if(html.split('</head>').length!==2||html.includes('rel="manifest"'))throw Error('Invalid launch entry');
 html=html.replace('</head>',launchHead+'</head>');
 const write=async(name,body)=>{
  await mkdir(new URL(dirname(name)+'/',output),{recursive:true});
  await writeFile(new URL(name,output),body);
 };
 for(const name of siteFiles){
  if(name==='index.html'){await write(name,html);continue;}
  await write(name,files.get(name)); // existing direct asset URLs stay usable
  if(!launchFiles.includes(name))await write(scope.slice(1)+name,files.get(name));
 }
 await write('_release.json',JSON.stringify({version})+'\n');
 return version;
}
