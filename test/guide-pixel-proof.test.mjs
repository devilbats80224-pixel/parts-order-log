import test from 'node:test';import assert from 'node:assert/strict';
import {verifyHighDPRGuidePatches} from '../browser/guide-pixel-proof.mjs';
test('device-pixel patch proof detects invisible or wrong guide content without changing tolerance',()=>{
 const blank=[248,250,252],ink=[28,55,42],tiles=Array.from({length:9},(_,j)=>({x:j*12,y:0,width:12,height:12,rgb:Array.from({length:144},(_,i)=>i%12<6?ink:blank).flat()}));
 const same={rgb:(x)=>x%12<6?ink:blank};
 assert.deepEqual(verifyHighDPRGuidePatches(tiles,same,blank,'synthetic control'),{matched:9,patches:9,pixels:1296});
 assert.throws(()=>verifyHighDPRGuidePatches(tiles,{rgb:()=>blank},blank,'blank'),/absent\/drifted/);
 assert.throws(()=>verifyHighDPRGuidePatches(tiles,{rgb:x=>x%12>=6?ink:blank},blank,'wrong positions'),/absent\/drifted/);
 assert.throws(()=>verifyHighDPRGuidePatches(tiles,{rgb:x=>x%12<6?[81,90,94]:blank},blank,'wrong ink'),/absent\/drifted/);
});
