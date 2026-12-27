import test from 'node:test';import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';import {createHash} from 'node:crypto';
import {guideContents,guideFiles} from '../scripts/illustrated-sop.mjs';import {app} from '../server.mjs';
test('actual packaged synthetic guide is public static only, no versioned duplicate, exact PNG type and bytes',async()=>{
 const src=new URL('../illustrated-sop/',import.meta.url),dist=new URL('../dist/',import.meta.url);
 const appFiles=new Map(await Promise.all(['index.html','app.mjs','model.mjs'].map(async p=>[p,await readFile(new URL('../public/'+p,import.meta.url))])));
 const files=await guideContents(src,appFiles);assert.equal(files.size,54);
 const changed=new Map(appFiles);changed.set('app.mjs',Buffer.from('changed'));await assert.rejects(guideContents(src,changed),/source or capture identity mismatch/);
 const server=app(':memory:');await new Promise(r=>server.listen(0,'127.0.0.1',r));
 try{const base='http://127.0.0.1:'+server.address().port;const version=JSON.parse(await readFile(new URL('_release.json',dist))).version;
 for(const name of guideFiles){const r=await fetch(base+'/'+name);assert.equal(r.status,200,name);if(name.endsWith('.png'))assert.equal(r.headers.get('content-type'),'image/png');assert.deepEqual(Buffer.from(await r.arrayBuffer()),files.get(name));}
 assert.equal((await fetch(base+'/_build/'+version+'/sop/index.html')).status,404);
 assert.equal((await fetch(base+'/sop/capture.json')).status,404);
 }finally{await new Promise(r=>server.close(r));}
});
