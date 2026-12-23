import test from 'node:test';
import assert from 'node:assert/strict';
import {decodePartPhoto,PART_PHOTO_MAX_BYTES} from '../hosted/part-photo.mjs';
import {syntheticPartJpeg} from '../test-fixtures/part-photo.mjs';
const b64=x=>x.toString('base64');
test('part photos admit bounded JPEG and preserve exact browser bytes',()=>{
 assert.deepEqual(decodePartPhoto(b64(syntheticPartJpeg())),syntheticPartJpeg());
 assert.deepEqual(decodePartPhoto(b64(syntheticPartJpeg(1,1024,1024))),syntheticPartJpeg(1,1024,1024));
});
test('part photos reject non-JPEG, malformed base64, camera metadata, oversize geometry and extra data',()=>{
 const good=syntheticPartJpeg();
 for(const input of [b64(Buffer.from('<svg></svg>')), ' '+b64(good),b64(good).slice(0,-1),
  b64(Buffer.alloc(PART_PHOTO_MAX_BYTES+1)),b64(syntheticPartJpeg(0,1025,8)),b64(syntheticPartJpeg(0,8,0)),
  b64(Buffer.concat([good,Buffer.from([0])])),b64(Buffer.concat([good.subarray(0,2),Buffer.from([255,225,0,4,0,0]),good.subarray(2)]))])
  assert.throws(()=>decodePartPhoto(input),{status:422});
});
