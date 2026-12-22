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
const structural=new Set(['field','field-order','column-layout','field-remove','field-restore','column-visibility','row-remove','row-restore','catalog-class','catalog-import']);
function memberView(state,role){
 if(role==='owner')return state;
 const {removedOrders,removedParts,removedFields,orderNumbers,...visible}=state;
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
export function store(pool,owner){
 const tx=async fn=>{
  const c=await pool.connect();
  try{
   await c.query('BEGIN');await c.query("SET LOCAL statement_timeout='4500ms'");
   const result=await fn(c);await c.query('COMMIT');return result;
  }catch(e){await c.query('ROLLBACK').catch(()=>{});throw e;}finally{c.release();}
 };
 async function auth(c,digest,requireOwner=false){
  const o=await c.query("SELECT role FROM parts_orders.sessions WHERE digest=$1 AND role='owner' AND owner_digest=$2 AND revoked_at IS NULL AND expires_at>now() FOR SHARE",[digest,owner]);
  if(o.rowCount)return 'owner';
  const m=await c.query(`SELECT s.role FROM parts_orders.sessions s JOIN parts_orders.invites i ON i.id=s.invite_id
   WHERE s.digest=$1 AND s.role='member' AND s.revoked_at IS NULL AND s.expires_at>now()
   AND i.revoked_at IS NULL FOR SHARE OF s,i`,[digest]);
  if(!m.rowCount)throw denied();
  if(requireOwner)throw forbidden();
  return 'member';
 }
 const insertSession=(c,digest,role,inviteId,proof)=>c.query(`INSERT INTO parts_orders.sessions(digest,role,invite_id,owner_digest,expires_at)
 VALUES ($1,$2,$3,$4,now()+CASE WHEN $2='owner' THEN interval '7 days' ELSE interval '90 days' END)`,[digest,role,inviteId,proof]);
 return {
  inspect:digest=>tx(c=>auth(c,digest)),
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
   return r.rows;
  }),
  createInvite:(digest,v)=>tx(async c=>{
   await auth(c,digest,true);
   await c.query('SELECT pg_advisory_xact_lock(548107)');
   const count=+(await c.query('SELECT count(*) AS n FROM parts_orders.invites WHERE revoked_at IS NULL AND (used_at IS NOT NULL OR expires_at>now())')).rows[0].n;
   if(count>=100)throw new AccessError(422,'邀請數已達上限，請先撤銷不用的邀請。');
   await c.query('INSERT INTO parts_orders.invites(id,digest,label) VALUES($1,$2,$3)',[v.id,v.digest,v.label]);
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
   const role=await auth(c,digest,structural.has(a.type)||(a.type==='catalog-links'&&Object.hasOwn(a,'machineNames'))||(a.type==='catalog-machines'&&Object.hasOwn(a,'newMachineModels')));
   const old=(await c.query('SELECT rev,state FROM parts_orders.ledger WHERE id=1 FOR UPDATE')).rows[0];
   if(a.type==='part'&&a.id&&a.baseRevision!==old.rev)throw conflict();
   let next;
   try{next=save(old.state,a);}catch(e){
    throw new AccessError(/^(?:另一個人|訂單版本已變更)/.test(e.message)?409:422,e.message==='不支援這個操作。'?'不支援這個操作。':e.message);
   }
   const serialized=JSON.stringify(next);
   if(Buffer.byteLength(serialized)>4000000)throw new AccessError(413,'訂單資料已達本版容量上限，請聯絡管理者。');
   const result=await c.query('UPDATE parts_orders.ledger SET rev=$1,state=$2::jsonb WHERE id=1 AND rev=$3',[next.revision,serialized,old.rev]);
   if(result.rowCount!==1)throw conflict();
   return memberView(next,role);
  })
 };
}
