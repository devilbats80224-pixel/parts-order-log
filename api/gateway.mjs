import {connect,store} from '../hosted/store.mjs';
import {handler} from '../hosted/handler.mjs';
let run;
export default {async fetch(req){
 try{
  if(!run){
   const {PARTS_DATABASE_URL,PARTS_PUBLIC_ORIGIN,PARTS_OWNER_TOKEN_SHA256,PARTS_DATABASE_CA_PEM}=process.env;
   const pool=connect(PARTS_DATABASE_URL,true,PARTS_DATABASE_CA_PEM);
   try{run=handler(store(pool,PARTS_OWNER_TOKEN_SHA256),PARTS_PUBLIC_ORIGIN,PARTS_OWNER_TOKEN_SHA256);}
   catch(e){await pool.end();throw e;}
  }
  return await run(req);
 }catch{
  return Response.json({error:'此私有工作區尚未完成設定。'},{status:503,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
 }
}};
