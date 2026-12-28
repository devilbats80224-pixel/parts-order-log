import {createHash,randomBytes,randomUUID,timingSafeEqual} from 'node:crypto';
import {AccessError} from './store.mjs';
import {decodePartPhoto,PART_PHOTO_MAX_BYTES} from './part-photo.mjs';
const secureHeaders={'cache-control':'no-store','content-type':'application/json; charset=utf-8','x-content-type-options':'nosniff','referrer-policy':'no-referrer'};
const name='__Host-parts_session';
const token=()=>randomBytes(32).toString('base64url');
const digest=v=>createHash('sha256').update(v).digest('hex');
const valid=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{43}$/.test(v);
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const response=(data,status=200,extra={})=>new Response(JSON.stringify(data),{status,headers:{...secureHeaders,...extra}});
const cookie=(s,n)=>`${name}=${s}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${n}`;
const invalid=()=>new AccessError(401,'請使用有效的邀請或管理通行碼。');
function session(req){
 const matching=(req.headers.get('cookie')??'').split(';').map(x=>x.trim()).filter(x=>x.startsWith(name+'='));
 const tok=matching[0]?.slice(name.length+1);
 if(matching.length!==1||!valid(tok))throw invalid();
 return digest(tok);
}
async function body(req,max=96000){
 if(!/^application\/json(?:;|$)/i.test(req.headers.get('content-type')??''))throw new AccessError(415,'請從本站網頁操作。');
 const reader=req.body?.getReader(), decoder=new TextDecoder();let s='',size=0;
 if(!reader)throw new AccessError(422,'缺少資料。');
 try{while(true){
  const {value,done}=await reader.read();if(done)break;
  size+=value.byteLength;if(size>max)throw new AccessError(413,'這次儲存的資料太多。');
  s+=decoder.decode(value,{stream:true});
 }}finally{await reader.cancel().catch(()=>{});}
 try{
  const b=JSON.parse(s+decoder.decode());
  if(!b||typeof b!=='object'||Array.isArray(b))throw Error();
  return b;
 }catch{throw new AccessError(422,'資料格式不正確。');}
}
export function handler(store,origin,owner){
 const u=new URL(origin);
 if(u.protocol!=='https:'||u.origin!==origin||!/^[0-9a-f]{64}$/.test(owner))throw Error('PARTS_ACCESS_NOT_CONFIGURED');
 return async req=>{
  try{
   const url=new URL(req.url);
   const path=url.pathname==='/api/gateway'?url.searchParams.get('__r'):url.pathname.slice(5);
   const photo=typeof path==='string'&&path.startsWith('part-photo/')?path.slice('part-photo/'.length):null;
   if(req.method==='GET'){
    if(path==='part-photo')return response({partIds:await store.listPartPhotos(session(req))});
    if(uuid(photo)){
     const bytes=await store.readPartPhoto(session(req),photo);
     if(!bytes)return response({error:'這個料件沒有圖片。'},404);
     return new Response(bytes,{headers:{...secureHeaders,'content-type':'image/jpeg','cross-origin-resource-policy':'same-origin'}});
    }
    if(path==='access'){
     let access={role:null};
     try{access=await store.inspectAccess(session(req));}catch(e){if(e.status!==401)throw e;}
     return response({mode:'shared',...access});
    }
    if(path==='state')return response(await store.read(session(req)));
    if(path==='invites')return response({invites:await store.listInvites(session(req))});
   }else if(req.method==='POST'||req.method==='DELETE'){
    if(req.headers.get('Origin')!==origin||req.headers.get('Sec-Fetch-Site')==='cross-site')throw new AccessError(403,'請從指定的本站網址操作。');
    if(uuid(photo)){
     const d=session(req);
     if(req.method==='DELETE'){await store.removePartPhoto(d,photo);return response({ok:true});}
     await store.checkPartPhotoWrite(d);
     const input=await body(req,Math.ceil(PART_PHOTO_MAX_BYTES / 3)*4+32);
     if(Object.keys(input).length!==1||!Object.hasOwn(input,'data'))throw new AccessError(422,'缺少圖片。');
     await store.writePartPhoto(d,photo,decodePartPhoto(input.data));return response({ok:true});
    }
    if(req.method!=='POST')return response({error:'找不到此操作。'},404);
    const a=await body(req);
    if(path==='enter'){
     if(!valid(a.code)||!['owner','invite'].includes(a.mode))throw invalid();
     const s=token(),proof=digest(a.code);
     if(a.mode==='owner'){
      if(!timingSafeEqual(Buffer.from(proof,'hex'),Buffer.from(owner,'hex')))throw invalid();
      await store.activateOwner(digest(s));
     }else await store.acceptInvite(proof,digest(s));
     return response({ok:true},200,{'set-cookie':cookie(s,86400*(a.mode==='owner'?7:90))});
    }
    const d=session(req);
    if(path==='logout'){await store.logout(d);return response({ok:true},200,{'set-cookie':cookie('',0)});}
    if(path==='state')return response(await store.write(d,a));
    if(path==='invite'){
     const text=(v,max)=>typeof v==='string'&&v.length<=max&&!/[\x00-\x1f\x7f]/u.test(v)?v.trim():null;
     const personName=text(a.personName??'',80),employeeId=text(a.employeeId??'',40);
     if(Object.keys(a).some(k=>!['personName','employeeId','canDeleteOrders'].includes(k))||personName===null||employeeId===null||!personName&&!employeeId||typeof a.canDeleteOrders!=='boolean')throw new AccessError(422,'必須設定姓名或工號及有效權限。');
     const s=token();await store.createInvite(d,{label:personName||employeeId,personName,employeeId,canDeleteOrders:a.canDeleteOrders,digest:digest(s),id:randomUUID()});
     return response({url:origin+'/#invite='+s},201);
    }
    if(path==='invite-permission'&&uuid(a.id)&&Object.keys(a).length===2&&typeof a.canDeleteOrders==='boolean'){await store.setInvitePermission(d,a.id,a.canDeleteOrders);return response({ok:true});}
    if(path==='revoke'&&uuid(a.id)){await store.revokeInvite(d,a.id);return response({ok:true});}
   }
   return response({error:'找不到此操作。'},404);
  }catch(e){
   if(e instanceof AccessError)return response({error:e.message},e.status);
   return response({error:'暫時無法連線到私有訂單資料庫。'},503);
  }
 };
}
