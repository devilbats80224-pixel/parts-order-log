import test from 'node:test';
import assert from 'node:assert/strict';
import {decodeSafePartPhoto} from '../public/part-photo-input.mjs';
import {syntheticPartJpeg} from '../test-fixtures/part-photo.mjs';
function png(w,h,animated=false){
 const a=Buffer.alloc(animated?53:45);
 Buffer.from('89504e470d0a1a0a0000000d49484452','hex').copy(a);
 a.writeUInt32BE(w,16);a.writeUInt32BE(h,20);a[24]=8;a[25]=2;
 a.write(animated?'acTL':'IDAT',37);return a;
}
function webp(w,h,animated=false,canvasW=w){
 const a=Buffer.alloc(38);
 a.write('RIFF');a.writeUInt32LE(a.length-8,4);a.write('WEBPVP8X',8);
 a.writeUInt32LE(10,16);a[20]=animated?2:0;a.writeUIntLE(canvasW-1,24,3);a.writeUIntLE(h-1,27,3);
 // Append simple VP8L chunk with its actual independent dimensions.
 const b=Buffer.alloc(14);b.write('VP8L');b.writeUInt32LE(5,4);b[8]=47;b.writeUInt32LE(((h-1)<<14)|(w-1),9);
 const out=Buffer.concat([a.subarray(0,30),b]);out.writeUInt32LE(out.length-8,4);return out;
}
const file=(t,b)=>new Blob([b],{type:'image/'+t});
test('part photo preflight rejects oversized JPEG, PNG and WebP before decoding any pixel',async()=>{
 let decodes=0;
 const decoder=()=>{decodes++;throw Error('must not reach decoder');};
 for(const x of [file('jpeg',syntheticPartJpeg(0,7000,7000)),file('png',png(7000,7000)),file('webp',webp(7000,7000))])
  await assert.rejects(decodeSafePartPhoto(x,decoder),/尺寸太大/);
 assert.equal(decodes,0);
});
test('part photo preflight accepts supported static headers and rejects animated, masquerading or conflicting files',async()=>{
 let decodes=0;
 const bitmap={width:8,height:8,close(){}};
 const decoder=()=>{decodes++;return bitmap;};
 for(const x of [file('jpeg',syntheticPartJpeg()),file('png',png(8,8)),file('webp',webp(8,8))])
  assert.equal(await decodeSafePartPhoto(x,decoder),bitmap);
 for(const [x,reason] of [[file('jpeg',png(8,8)),/無法辨識/],[file('png',png(8,8,true)),/動態/],
  [file('webp',webp(8,8,true)),/動態/],[file('webp',webp(8,8,false,9)),/無法辨識/],[file('heic',png(8,8)),/HEIC/]])
  await assert.rejects(decodeSafePartPhoto(x,decoder),reason);
 assert.equal(decodes,3);
});

test('PNG IDAT needs its original declared bytes and CRC before decoder is invoked',async()=>{
 const extra=png(8,8);extra.writeUInt32BE(20,33);
 let n=0;
 for(const bytes of [extra,png(8,8).subarray(0,44)]){
  await assert.rejects(decodeSafePartPhoto(file('png',bytes),()=>{n++;throw Error('unexpected decoder call');}),/無法辨識/);
 }
 assert.equal(n,0);
});
