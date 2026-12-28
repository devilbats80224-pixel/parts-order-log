import test from 'node:test';import assert from 'node:assert/strict';
import {fresh,save,removedOrderBatches} from '../public/model.mjs';
test('only a server-bound member identity may soft-delete, never self-report or restore/purge',()=>{
 const s=fresh();save(s,{type:'create',rows:[{partId:'sample-a',qty:1}]});
 const a={type:'batch-remove',batchId:s.orders[0].batchId,baseRevision:s.revision};
 const before=structuredClone(s),bound={auditRole:'member',boundOrderActor:'測試人員／TEST-E01'};
 assert.throws(()=>save(s,a,{auditRole:'member'}),/管理者|綁定/);assert.deepEqual(s,before);
 assert.throws(()=>save(s,{...a,actor:'假資料'},bound),/自行|身分/);assert.deepEqual(s,before);
 save(s,a,bound);
 const g=removedOrderBatches(s)[0];assert.equal(g.rows[0].actor,'測試人員／TEST-E01');assert.equal(g.rows[0].actorKind,'invite-bound');
 assert.equal(s.orderAudit[0].actorKind,'invite-bound');assert.equal(s.orderAudit[0].role,'member');
 const removed=structuredClone(s);
 assert.throws(()=>save(s,{type:'batch-restore',removalId:g.removalId,baseRevision:s.revision},bound),/管理者/);
 assert.throws(()=>save(s,{type:'batch-purge',removalId:g.removalId,baseRevision:s.revision,confirmNumber:g.number,confirmCount:1},bound),/管理者/);
 assert.deepEqual(s,removed);
});
