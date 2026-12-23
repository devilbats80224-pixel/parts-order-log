const maxHeader=256*1024,maxFile=20*1024*1024,maxPixels=25000000,maxSide=8192;
const formats=new Set(['image/jpeg','image/png','image/webp']);
const bad=()=>new Error('無法辨識圖片，請改選 JPG、PNG 或 WebP。');
const large=()=>new Error('圖片尺寸太大，請先縮小再上傳。');
const animation=()=>new Error('請選擇靜態照片，不支援動態圖片。');
const ascii=(a,at,str)=>at+str.length<=a.length&&[...str].every((c,i)=>a[at+i]===c.charCodeAt(0));
function bound(width,height){
 if(!width||!height)throw bad();
 if(width>maxSide||height>maxSide||width*height>maxPixels)throw large();
 return {width,height};
}
function jpeg(a,v){
 if(v.byteLength<4||v.getUint16(0)!==0xffd8)throw bad();
 for(let at=2;at+3<a.length;){
  if(a[at++]!==255)throw bad();
  while(a[at]===255)at++;
  const mark=a[at++];
  if(at+2>a.length||mark===0||mark===0xd8||mark===0xd9||mark===0xda)throw bad();
  const len=v.getUint16(at);
  if(len<2||at+len>a.length)throw bad();
  if([0xc0,0xc1,0xc2].includes(mark)){
   if(len<11||a[at+2]!==8||![1,3,4].includes(a[at+7])||len!==8+3*a[at+7])throw bad();
   return bound(v.getUint16(at+5),v.getUint16(at+3));
  }
  at+=len;
 }
 throw bad();
}
function png(a,v,fileSize){
 if(a.length<33||v.getUint32(0)!==0x89504e47||v.getUint32(4)!==0x0d0a1a0a||v.getUint32(8)!==13||!ascii(a,12,'IHDR'))throw bad();
 const size=bound(v.getUint32(16),v.getUint32(20));
 for(let at=33;at+8<=a.length;){
  const end=at+12+v.getUint32(at);
  if(end>fileSize)throw bad();
  if(ascii(a,at+4,'acTL'))throw animation();
  if(ascii(a,at+4,'IDAT'))return size;
  if(ascii(a,at+4,'IEND'))throw bad();
  at=end;
 }
 throw bad();
}
function webp(a,v,fileSize){
 if(a.length<20||!ascii(a,0,'RIFF')||!ascii(a,8,'WEBP')||v.getUint32(4,true)+8!==fileSize)throw bad();
 const u24=at=>a[at]+a[at+1]*256+a[at+2]*65536;
 let declared=null;
 for(let at=12;at+8<=a.length;){
  const len=v.getUint32(at+4,true),p=at+8,end=p+len;
  if(end>fileSize)throw bad();
  if(ascii(a,at,'VP8X')){
   if(declared||len!==10||end>a.length)throw bad();
   if(a[p]&2)throw animation();
   declared=bound(u24(p+4)+1,u24(p+7)+1);
  }else if(ascii(a,at,'ANIM')||ascii(a,at,'ANMF'))throw animation();
  else if(ascii(a,at,'VP8 ')||ascii(a,at,'VP8L')){
   let size;
   if(ascii(a,at,'VP8 ')){
    if(len<10||p+10>a.length||(a[p]&1)||a[p+3]!==157||a[p+4]!==1||a[p+5]!==42)throw bad();
    size=bound(v.getUint16(p+6,true)&0x3fff,v.getUint16(p+8,true)&0x3fff);
   }else{
    if(len<5||p+5>a.length||a[p]!==47||a[p+4]>>5)throw bad();
    const bits=v.getUint32(p+1,true);
    size=bound((bits&0x3fff)+1,((bits>>>14)&0x3fff)+1);
   }
   if(declared&&(size.width!==declared.width||size.height!==declared.height))throw bad();
   return size;
  }
  at=end+(len&1);
 }
 throw bad();
}
export async function decodeSafePartPhoto(file,decoder=globalThis.createImageBitmap){
 if(!file||!formats.has(file.type)||!file.size||file.size>maxFile)throw new Error('請選擇 20 MB 以下的 JPG、PNG 或 WebP；HEIC 請先轉成 JPG。');
 const a=new Uint8Array(await file.slice(0,maxHeader).arrayBuffer()),v=new DataView(a.buffer);
 const size=file.type==='image/jpeg'?jpeg(a,v):file.type==='image/png'?png(a,v,file.size):webp(a,v,file.size);
 let bitmap;
 try{bitmap=await decoder(file);}catch{throw new Error('圖片無法開啟，請換一張。');}
 // EXIF orientation can swap axes; all other dimension disagreements fail closed.
 if(!(bitmap.width===size.width&&bitmap.height===size.height||bitmap.width===size.height&&bitmap.height===size.width)){
  bitmap.close();throw bad();
 }
 return bitmap;
}
