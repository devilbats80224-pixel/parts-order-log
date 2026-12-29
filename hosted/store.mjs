import pg from 'pg';
import {X509Certificate} from 'node:crypto';
import {save,numberedOrderBatches,orderGroupId} from '../public/model.mjs';
export class AccessError extends Error{
 constructor(status,message){super(message);this.status=status;}
}
const denied=()=>new AccessError(401,'請使用有效的邀請或管理通行碼。');
const forbidden=()=>new AccessError(403,'這個操作只限管理者。');
const conflict=()=>new AccessError(409,'資料已被更新，請重新載入再試。');
export function tlsOptions(pem){
 if(typeof pem!=='string'||pem.length>10000||!/^-----BEGIN CERTIFICATE-----[\s\S]+-----END CERTIFICATE-----\s*$/.test(pem))throw Error('PARTS_STORE_CA_REQUIRED');
 try{if(!new X509Certificate(pem).ca)throw Error();}catch{throw Error('PARTS_STORE_CA_REQUIRED');}
 return {rejectUnauthorized:true,ca:pem};
}
export function connect(connectionString,tls=true,ca){
 if(!connectionString)throw Error('PARTS_STORE_NOT_CONFIGURED');
 const url=new URL(connectionString);
 if(!['postgres:','postgresql:'].includes(url.protocol)||!/^parts_orders_runtime(?:\.[A-Za-z0-9-]+)?$/.test(decodeURIComponent(url.username)))throw Error('PARTS_STORE_ROLE_REQUIRED');
 // Only an app-owned role; options from the DSN must never disable TLS or inject runtime SQL.
 if([...url.searchParams.keys()].some(k=>k!=='sslmode'))throw Error('PARTS_STORE_DSN_OPTIONS_UNSUPPORTED');
 url.search='';
 return new pg.Pool({connectionString:url.href,ssl:tls?tlsOptions(ca):undefined,max:2,connectionTimeoutMillis:5000,idleTimeoutMillis:10000});
}
const structural=new Set(['field','field-order','column-layout','field-remove','field-restore','column-visibility','row-remove','row-restore','batch-remove','batch-restore','batch-purge','row-purge','catalog-class','catalog-import','batch-note']);
function memberView(state,role){
 const {inviteProfiles,...stateWithoutProfiles}=state;
 if(role==='owner')return stateWithoutProfiles;
 const {removedOrders,removedParts,removedFields,orderNumbers,orderAudit,orderOpenings,...visible}=stateWithoutProfiles;
 // Both roles see identical numbers and opening times for active orders only.
 const groups=numberedOrderBatches(state);
 const opened=new Map(groups.map(g=>[g.id,g.openedAt]));
 visible.orderNumbers=Object.fromEntries(groups.map(g=>[g.id,g.number]));
 visible.orders=visible.orders.map(o=>({...o,batchOpenedAt:opened.get(orderGroupId(o))??null}));
 for(const scope of ['orders','parts']){
  const removed=new Set((removedFields?.[scope]??[]).map(x=>x.field.id));
  if(removed.size)visible[scope]=visible[scope].map(record=>record.custom?{...record,custom:Object.fromEntries(Object.entries(record.custom).filter(([key])=>!removed.has(key)))}:record);
 }
 return visible;
}
// Profiles are server-only ledger metadata keyed by the existing immutable
// invite UUID, never the invitation code or session digest. Old invites lack
// a profile and retain their original non-deletion access.
function profileFields(value){
 const text=(v,max)=>typeof v==='string'&&v.length<=max&&!/[\x00-\x1f\x7f]/u.test(v)?v.trim():null;
 const personName=text(value?.personName,80),employeeId=text(value?.employeeId,40);
 if(personName===null||employeeId===null||!personName&&!employeeId||typeof value.canDeleteOrders!=='boolean')return null;
 return {personName,employeeId,canDeleteOrders:value.canDeleteOrders};
}
const profileFor=(state,id)=>id&&Object.hasOwn(state.inviteProfiles??{},id)?profileFields(state.inviteProfiles[id]):null;
const boundLabel=profile=>[profile.personName,profile.employeeId].filter(Boolean).join('／');
export function store(pool,owner){
 const tx=async fn=>{
  const c=await pool.connect();
  try{
   await c.query('BEGIN');await c.query("SET LOCAL statement_timeout='4500ms'");
   const result=await fn(c);await c.query('COMMIT');return result;
  }catch(e){await c.query('ROLLBACK').catch(()=>{});throw e;}finally{c.release();}
 };
 async function authContext(c,digest,requireOwner=false){
  const o=await c.query("SELECT role FROM parts_orders.sessions WHERE digest=$1 AND role='owner' AND owner_digest=$2 AND revoked_at IS NULL AND expires_at>now() FOR SHARE",[digest,owner]);
  if(o.rowCount)return {role:'owner'};
  const m=await c.query(`SELECT s.role,s.invite_id FROM parts_orders.sessions s JOIN parts_orders.invites i ON i.id=s.invite_id
   WHERE s.digest=$1 AND s.role='member' AND s.revoked_at IS NULL AND s.expires_at>now()
   AND i.revoked_at IS NULL FOR SHARE OF s,i`,[digest]);
  if(!m.rowCount)throw denied();
  if(requireOwner)throw forbidden();
  return {role:'member',inviteId:m.rows[0].invite_id};
 }
 const auth=async(c,digest,requireOwner=false)=>(await authContext(c,digest,requireOwner)).role;
 const activePart=(state,id)=>state.parts.some(p=>p.id===id);
 const visiblePart=(state,id)=>activePart(state,id)||state.orders.some(p=>p.partId===id);
 const photoMissing=()=>new AccessError(404,'找不到此料件。');
 const photoCapacity=()=>new AccessError(413,'圖片總容量已滿，請先移除不用的料件圖片。');
 const readState=async(c,lock=false)=>(await c.query('SELECT state FROM parts_orders.ledger WHERE id=1'+(lock?' FOR SHARE':''))).rows[0].state;
 const lockedLedger=async c=>(await c.query('SELECT rev,state FROM parts_orders.ledger WHERE id=1 FOR UPDATE')).rows[0];
 const persistLedger=async(c,old,next)=>{
  const serialized=JSON.stringify(next);
  if(Buffer.byteLength(serialized)>4000000)throw new AccessError(413,'訂單資料已達本版容量上限，請聯絡管理者。');
  const result=await c.query('UPDATE parts_orders.ledger SET rev=$1,state=$2::jsonb WHERE id=1 AND rev=$3',[next.revision,serialized,old.rev]);
  if(result.rowCount!==1)throw conflict();
 };
 const setProfile=async(c,id,profile)=>{
  const old=await lockedLedger(c),next={...old.state,revision:old.rev+1,inviteProfiles:{...old.state.inviteProfiles,[id]:profile}};
  await persistLedger(c,old,next);
 };

 const insertSession=(c,digest,role,inviteId,proof)=>c.query(`INSERT INTO parts_orders.sessions(digest,role,invite_id,owner_digest,expires_at)
 VALUES ($1,$2,$3,$4,now()+CASE WHEN $2='owner' THEN interval '7 days' ELSE interval '90 days' END)`,[digest,role,inviteId,proof]);
 return {
  checkPartPhotoWrite:digest=>tx(c=>auth(c,digest,true)),
  listPartPhotos:digest=>tx(async c=>{
   await auth(c,digest);
   const state=await readState(c), visible=new Set([...state.parts.map(p=>p.id),...state.orders.map(o=>o.partId)]);
   return (await c.query('SELECT part_id FROM parts_orders.part_photos')).rows.map(r=>r.part_id).filter(id=>visible.has(id));
  }),
  readPartPhoto:(digest,id)=>tx(async c=>{
   await auth(c,digest);
   if(!visiblePart(await readState(c),id))return null;
   return (await c.query('SELECT jpeg FROM parts_orders.part_photos WHERE part_id=$1',[id])).rows[0]?.jpeg??null;
  }),
  writePartPhoto:(digest,id,bytes)=>tx(async c=>{
   await auth(c,digest,true);
   // Serialize cap accounting; the existing ledger is only read and locked to
   // keep the part active through the picture write, not rewritten or versioned.
   await c.query('SELECT pg_advisory_xact_lock(548108)');
   if(!activePart(await readState(c,true),id))throw photoMissing();
   const used=Number((await c.query('SELECT COALESCE(sum(octet_length(jpeg)),0) AS used FROM parts_orders.part_photos WHERE part_id<>$1',[id])).rows[0].used);
   if(used+bytes.length>33554432)throw photoCapacity();
   await c.query('INSERT INTO parts_orders.part_photos(part_id,jpeg) VALUES ($1,$2) ON CONFLICT(part_id) DO UPDATE SET jpeg=EXCLUDED.jpeg',[id,bytes]);
  }),
  removePartPhoto:(digest,id)=>tx(async c=>{
   await auth(c,digest,true);
   await c.query('SELECT pg_advisory_xact_lock(548108)');
   await c.query('DELETE FROM parts_orders.part_photos WHERE part_id=$1',[id]);
  }),
  inspect:digest=>tx(c=>auth(c,digest)),
  inspectAccess:digest=>tx(async c=>{
   const ctx=await authContext(c,digest);if(ctx.role==='owner')return {role:'owner'};
   const p=profileFor(await readState(c),ctx.inviteId);return {role:'member',...(p??{personName:'',employeeId:'',canDeleteOrders:false})};
  }),
  activateOwner:digest=>tx(c=>insertSession(c,digest,'owner',null,owner)),
  acceptInvite:(inviteDigest,sessionDigest)=>tx(async c=>{
   const r=await c.query('UPDATE parts_orders.invites SET used_at=now() WHERE digest=$1 AND used_at IS NULL AND revoked_at IS NULL AND expires_at>now() RETURNING id',[inviteDigest]);
   if(!r.rowCount)throw denied();
   await insertSession(c,sessionDigest,'member',r.rows[0].id,null);
  }),
  logout:digest=>tx(async c=>{await c.query('UPDATE parts_orders.sessions SET revoked_at=now() WHERE digest=$1 AND revoked_at IS NULL',[digest]);}),
  listInvites:digest=>tx(async c=>{
   await auth(c,digest,true);
   const r=await c.query('SELECT id,label,created_at,expires_at,used_at,revoked_at FROM parts_orders.invites ORDER BY created_at DESC LIMIT 200');
   const state=await readState(c);return r.rows.map(i=>({...i,profile:profileFor(state,i.id)}));
  }),
  createInvite:(digest,v)=>tx(async c=>{
   await auth(c,digest,true);
   await c.query('SELECT pg_advisory_xact_lock(548107)');
   const count=+(await c.query('SELECT count(*) AS n FROM parts_orders.invites WHERE revoked_at IS NULL AND (used_at IS NOT NULL OR expires_at>now())')).rows[0].n;
   if(count>=100)throw new AccessError(422,'邀請數已達上限，請先撤銷不用的邀請。');
   const profile=profileFields(v);if(!profile)throw new AccessError(422,'必須設定姓名或工號及有效權限。');
   await c.query('INSERT INTO parts_orders.invites(id,digest,label) VALUES($1,$2,$3)',[v.id,v.digest,v.label]);
   await setProfile(c,v.id,profile);
  }),
  setInvitePermission:(digest,id,canDeleteOrders)=>tx(async c=>{
   await auth(c,digest,true);
   const i=await c.query('SELECT id FROM parts_orders.invites WHERE id=$1 AND revoked_at IS NULL AND (used_at IS NOT NULL OR expires_at>now()) FOR UPDATE',[id]);
   if(!i.rowCount)throw new AccessError(404,'這個邀請不存在或已撤銷。');
   if(typeof canDeleteOrders!=='boolean')throw new AccessError(422,'請確認刪除權限設定。');
   const old=await lockedLedger(c),profile=profileFor(old.state,id);
   if(!profile)throw new AccessError(422,'舊邀請未綁定個人身分，請重新建立個人邀請。');
   if(profile.canDeleteOrders===canDeleteOrders)return;
   const next={...old.state,revision:old.rev+1,inviteProfiles:{...old.state.inviteProfiles,[id]:{...profile,canDeleteOrders}}};
   await persistLedger(c,old,next);
  }),
  revokeInvite:(digest,id)=>tx(async c=>{
   await auth(c,digest,true);
   const r=await c.query('UPDATE parts_orders.invites SET revoked_at=now() WHERE id=$1 AND revoked_at IS NULL',[id]);
   if(!r.rowCount)throw new AccessError(404,'這個邀請不存在或已撤銷。');
  }),
  read:digest=>tx(async c=>{
   const role=await auth(c,digest);
   return memberView((await c.query('SELECT state FROM parts_orders.ledger WHERE id=1')).rows[0].state,role);
  }),
  write:(digest,a)=>tx(async c=>{
   const softDelete=a.type==='batch-remove'||a.type==='row-remove'&&a.scope==='orders';
   const ctx=await authContext(c,digest,!softDelete&&(structural.has(a.type)||(a.type==='catalog-links'&&Object.hasOwn(a,'machineNames'))||(a.type==='catalog-machines'&&Object.hasOwn(a,'newMachineModels'))));
   const erasingPart=a.type==='row-purge'&&a.scope==='parts';
   // Use the same ordering as photo writes: photo lock before ledger lock.
   if(erasingPart)await c.query('SELECT pg_advisory_xact_lock(548108)');
   const role=ctx.role,old=await lockedLedger(c);
   let boundOrderActor;
   if(softDelete&&role==='member'){
    const profile=profileFor(old.state,ctx.inviteId);
    if(!profile?.canDeleteOrders)throw forbidden();
    if(Object.hasOwn(a,'actor'))throw new AccessError(422,'成員不得自行指定身分。');
    boundOrderActor=boundLabel(profile);
   }
   if(a.type==='part'&&a.id&&a.baseRevision!==old.rev)throw conflict();
   let next;
   try{next=save(old.state,a,{auditRole:role,boundOrderActor});}catch(e){
    throw new AccessError(/^(?:另一個人|訂單版本已變更)/.test(e.message)?409:422,e.message==='不支援這個操作。'?'不支援這個操作。':e.message);
   }
   await persistLedger(c,old,next);
   // Preserve photos required by historical/current orders. Otherwise remove
   // the unused master photo in this same transaction (optional pre-photo schema supported).
   if(erasingPart&&!next.orders.some(o=>o.partId===a.id)&&!(next.removedOrders??[]).some(x=>x.record.partId===a.id)){
    const table=(await c.query("SELECT to_regclass('parts_orders.part_photos') IS NOT NULL AS ready")).rows[0].ready;
    if(table)await c.query('DELETE FROM parts_orders.part_photos WHERE part_id=$1',[a.id]);
   }
   return memberView(next,role);
  })
 };
}
