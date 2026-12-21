import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {dirname,resolve} from 'node:path';
const require=createRequire(import.meta.url);
const root=resolve(dirname(require.resolve('fflate')),'..');
const src=await readFile(resolve(root,'esm/browser.js'),'utf8');
const notice=await readFile(resolve(root,'LICENSE'),'utf8');
await mkdir(new URL('../public/vendor/',import.meta.url),{recursive:true});
await writeFile(new URL('../public/vendor/fflate.mjs',import.meta.url), '/*\n'+notice.replaceAll('*/','* /')+'\n*/\n'+src);
