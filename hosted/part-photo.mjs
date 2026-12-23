import {AccessError} from './store.mjs';

export const PART_PHOTO_MAX_BYTES=196608;
export const PART_PHOTO_MAX_SIDE=1024;
const invalid=()=>new AccessError(422,'圖片無法讀取，請重新選擇 JPG 或 PNG 照片。');

// Admit only bounded static browser JPEG. Scan the marker structure until EOI;
// entropy-coded scan data may use stuffed FF00 or restart markers but never
// authorizes a different content type. Reject bytes after the first EOI.
export function decodePartPhoto(input){
 if(typeof input!=='string'||input.length>Math.ceil(PART_PHOTO_MAX_BYTES/3)*4||!/^[A-Za-z0-9+/]+={0,2}$/.test(input)||input.length%4)throw invalid();
 const x=Buffer.from(input,'base64');
 if(x.length<32||x.length>PART_PHOTO_MAX_BYTES||x.toString('base64')!==input||x[0]!==255||x[1]!==216)throw invalid();
 let at=2,frame=false,scan=false,entropy=false;
 while(at<x.length){
  if(entropy&&x[at]!==255){at++;continue;}
  if(x[at++]!==255)throw invalid();
  while(x[at]===255)at++;
  const marker=x[at++];
  if(entropy&&(marker===0||marker>=208&&marker<=215))continue;
  entropy=false;
  if(marker===217){if(at!==x.length||!frame||!scan)throw invalid();return x;}
  // APP0/APP14 interoperability, JPEG quantization/Huffman/restart tables,
  // baseline or progressive 8-bit frame, and one or more scan headers.
  if(![224,238,219,196,221,192,194,218].includes(marker)||at+2>x.length)throw invalid();
  const len=x.readUInt16BE(at),end=at+len;
  if(len<2||end>x.length)throw invalid();
  if(marker===192||marker===194){
   if(frame||len<11||x[at+2]!==8)throw invalid();
   const height=x.readUInt16BE(at+3),width=x.readUInt16BE(at+5),components=x[at+7];
   if(!width||!height||width>PART_PHOTO_MAX_SIDE||height>PART_PHOTO_MAX_SIDE||![1,3].includes(components)||len!==8+3*components)throw invalid();
   frame=true;
  }
  if(marker===218){
   if(!frame||len<8||![1,2,3].includes(x[at+2])||len!==6+2*x[at+2])throw invalid();
   scan=true;entropy=true;
  }
  at=end;
 }
 throw invalid();
}
