import {AccessError} from './store.mjs';

export const PART_PHOTO_MAX_BYTES=196608;
export const PART_PHOTO_MAX_SIDE=1024;
const invalid=()=>new AccessError(422,'圖片無法讀取，請重新選擇 JPG、PNG 或 WebP 照片。');
const canvasIcc=Buffer.from('ICC_PROFILE\0','ascii');
function verifyCanvasColorProfile(data){
 // A bounded single-segment ICC colour profile emitted by canvas encoders.
 // It is checked structurally but never retained or passed to a decoder.
 if(data.length<14+132||data.length>14+8192||!data.subarray(0,12).equals(canvasIcc)||data[12]!==1||data[13]!==1)throw invalid();
 const profile=data.subarray(14),count=profile.readUInt32BE(128),tableEnd=132+12*count;
 if(profile.readUInt32BE(0)!==profile.length||profile.toString('ascii',36,40)!=='acsp'||
   !['RGB ','GRAY'].includes(profile.toString('ascii',16,20))||!['XYZ ','Lab '].includes(profile.toString('ascii',20,24))||
   count<1||count>64||tableEnd>profile.length)throw invalid();
 for(let at=132;at<tableEnd;at+=12){
  const offset=profile.readUInt32BE(at+4),size=profile.readUInt32BE(at+8);
  if(offset<tableEnd||offset%4||size<8||offset+size>profile.length)throw invalid();
 }
}

// Admit only bounded static browser JPEG. Scan the marker structure until EOI;
// entropy-coded scan data may use stuffed FF00 or restart markers but never
// authorizes a different content type. Reject bytes after the first EOI.
export function decodePartPhoto(input){
 if(typeof input!=='string'||input.length>Math.ceil(PART_PHOTO_MAX_BYTES/3)*4||!/^[A-Za-z0-9+/]+={0,2}$/.test(input)||input.length%4)throw invalid();
 const x=Buffer.from(input,'base64');
 if(x.length<32||x.length>PART_PHOTO_MAX_BYTES||x.toString('base64')!==input||x[0]!==255||x[1]!==216)throw invalid();
 let at=2,frame=false,scan=false,entropy=false,icc=null,jfif=false,adobe=false;
 while(at<x.length){
  if(entropy&&x[at]!==255){at++;continue;}
  const start=at;
  if(x[at++]!==255)throw invalid();
  while(x[at]===255)at++;
  const marker=x[at++];
  if(entropy&&(marker===0||marker>=208&&marker<=215))continue;
  entropy=false;
  if(marker===217){if(at!==x.length||!frame||!scan||icc&&x.length-(icc[1]-icc[0])<32)throw invalid();return icc?Buffer.concat([x.subarray(0,icc[0]),x.subarray(icc[1])]):x;}
  // APP0/APP14 interoperability, JPEG quantization/Huffman/restart tables,
  // baseline or progressive 8-bit frame, and one or more scan headers.
  if(![224,226,238,219,196,221,192,194,218].includes(marker)||at+2>x.length)throw invalid();
  const len=x.readUInt16BE(at),end=at+len;
  if(len<2||end>x.length)throw invalid();
  if(marker===224){
   if(jfif||frame||scan||len!==16||x.toString('ascii',at+2,at+7)!=='JFIF\0'||x[at+14]!==0||x[at+15]!==0)throw invalid();
   jfif=true;
  }
  if(marker===238){
   if(adobe||frame||scan||len!==14||x.toString('ascii',at+2,at+7)!=='Adobe')throw invalid();
   adobe=true;
  }
  if(marker===226){
   if(icc||frame||scan)throw invalid();
   verifyCanvasColorProfile(x.subarray(at+2,end));
   icc=[start,end];
  }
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
