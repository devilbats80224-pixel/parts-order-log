import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {dirname,resolve} from 'node:path';
import {siteFiles} from '../static-web.mjs';
import {buildWebRelease} from './web-release.mjs';
import {buildIllustratedGuide} from './illustrated-sop.mjs';
const require=createRequire(import.meta.url);
const root=resolve(dirname(require.resolve('fflate')),'..');
const src=await readFile(resolve(root,'esm/browser.js'),'utf8');
const notice=await readFile(resolve(root,'LICENSE'),'utf8');
await mkdir(new URL('../public/vendor/',import.meta.url),{recursive:true});
const vendor=Buffer.from('/*\n'+notice.replaceAll('*/','* /')+'\n*/\n'+src);
await writeFile(new URL('../public/vendor/fflate.mjs',import.meta.url),vendor);
const files=new Map(await Promise.all(siteFiles.map(async name=>[name,name==='vendor/fflate.mjs'?vendor:await readFile(new URL('../public/'+name,import.meta.url))])));
await buildWebRelease(files,new URL('../dist/',import.meta.url));

await buildIllustratedGuide(new URL('../illustrated-sop/',import.meta.url),new URL('../dist/',import.meta.url),files);
