import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';

test('built entry and every relative descendant live at one content version',async()=>{
 const dir=new URL('../dist/',import.meta.url);
 const html=await readFile(new URL('index.html',dir),'utf8');
 const marker=JSON.parse(await readFile(new URL('_release.json',dir),'utf8'));
 assert.match(marker.version,/^[0-9a-f]{64}$/);
 const prefix='_build/'+marker.version+'/';
 assert.ok(html.includes('src="/'+prefix+'app.mjs"')&&html.includes('href="/'+prefix+'style.css"'));
 const pending=['app.mjs','style.css'], observed=new Set();
 while(pending.length){
  const asset=pending.pop();if(observed.has(asset))continue;observed.add(asset);
  const scoped=await readFile(new URL(prefix+asset,dir));
  const raw=await readFile(new URL(asset,dir));
  assert.equal(createHash('sha256').update(scoped).digest('hex'),createHash('sha256').update(raw).digest('hex'));
  const imports=[...scoped.toString().matchAll(/(?:from\s*|import\(\s*)['"]\.\/([^'"]+)['"]/g)];
  for(const match of imports)pending.push(new URL(match[1],new URL(asset,'https://fixture.invalid')).pathname.slice(1));
 }
 for(const asset of ['model.mjs','sharing.mjs','material-ui.mjs','material-import.mjs','xlsx-reader.mjs','vendor/fflate.mjs'])
  assert.ok(observed.has(asset),'release graph must contain '+asset);
});
