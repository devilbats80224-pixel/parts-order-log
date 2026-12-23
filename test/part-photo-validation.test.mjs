import test from 'node:test';
import assert from 'node:assert/strict';
import {decodePartPhoto,PART_PHOTO_MAX_BYTES} from '../hosted/part-photo.mjs';
import {syntheticPartJpeg,chromiumPartJpeg} from '../test-fixtures/part-photo.mjs';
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

test('real Chromium canvas JPEG allows one valid ICC profile but stores no profile or private metadata',()=>{
 const browser=chromiumPartJpeg(),start=20,end=start+2+472;
 assert.equal(browser.readUInt16BE(start),0xffe2);
 assert.deepEqual(decodePartPhoto(b64(browser)),Buffer.concat([browser.subarray(0,start),browser.subarray(end)]));
 for(const [at,value] of [[start+4,0x45],[start+16,2],[start+17,2],[start+18+36,0],[start+18+132+4,0xff]]){
  const changed=Buffer.from(browser);changed[at]=value;
  assert.throws(()=>decodePartPhoto(b64(changed)),{status:422});
 }
 const badApp0=Buffer.from(browser);badApp0[6]=0;assert.throws(()=>decodePartPhoto(b64(badApp0)),{status:422});
 const duplicate=Buffer.concat([browser.subarray(0,start),browser.subarray(start,end),browser.subarray(start)]);
 assert.throws(()=>decodePartPhoto(b64(duplicate)),{status:422});
});
