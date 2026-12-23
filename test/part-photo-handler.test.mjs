import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,createHash} from 'node:crypto';
import {handler} from '../hosted/handler.mjs';
import {AccessError} from '../hosted/store.mjs';
import {syntheticPartJpeg,undersizedPhotoAfterColorStrip} from '../test-fixtures/part-photo.mjs';

test('private part photo route enforces member reads, owner writes and same-origin mutation',async()=>{
 const origin='https://parts-test.invalid', id=crypto.randomUUID(), pictured=syntheticPartJpeg();
 const token=()=>randomBytes(32).toString('base64url'), owner=token(), member=token(), H=x=>createHash('sha256').update(x).digest('hex');
 const assertAccess=(digest,write=false)=>{
  if(digest!==H(owner)&&digest!==H(member))throw new AccessError(401,'not signed in');
  if(write&&digest!==H(owner))throw new AccessError(403,'not owner');
 };
 let image=null,writes=0;
 const router=handler({
  listPartPhotos(d){assertAccess(d);return image?[id]:[];},
  readPartPhoto(d,i){assertAccess(d);assert.equal(i,id);return image;},
  checkPartPhotoWrite(d){assertAccess(d,true);},
  writePartPhoto(d,i,b){assertAccess(d,true);assert.equal(i,id);image=b;writes++;},
  removePartPhoto(d,i){assertAccess(d,true);assert.equal(i,id);image=null;writes++;}
 },origin,H(owner));
 const send=(path,method='GET',tok='',body=null,requestOrigin=origin)=>router(new Request(origin+'/api/gateway?__r='+encodeURIComponent(path),{method,
  headers:{...(tok?{cookie:'__Host-parts_session='+tok}:{}),...(method!=='GET'?{origin:requestOrigin}:{}),...(body?{'content-type':'application/json'}:{})},
  ...(body?{body:JSON.stringify(body)}:{})}));
 const item='part-photo/'+id, body={data:pictured.toString('base64')};
 assert.equal((await send(item)).status,401);
 assert.equal((await send(item,'GET',member)).status,404);
 assert.equal((await send(item,'POST',member,body)).status,403);
 assert.equal((await send(item,'POST',owner,body,'https://other.invalid')).status,403);
 assert.equal((await send(item,'POST',owner,{...body,extra:1})).status,422);
 assert.equal((await send(item,'POST',owner,{data:undersizedPhotoAfterColorStrip().toString('base64')})).status,422);
 assert.equal(writes,0);
 assert.equal((await send(item,'POST',owner,body)).status,200);
 const result=await send(item,'GET',member);
 assert.equal(result.status,200);assert.equal(result.headers.get('content-type'),'image/jpeg');
 assert.equal(result.headers.get('cache-control'),'no-store');assert.equal(result.headers.get('cross-origin-resource-policy'),'same-origin');
 assert.deepEqual(Buffer.from(await result.arrayBuffer()),pictured);
 assert.deepEqual(await (await send('part-photo','GET',member)).json(),{partIds:[id]});
 assert.equal((await send(item,'DELETE',member)).status,403);
 assert.equal((await send(item,'DELETE',owner)).status,200);
 assert.equal((await send(item,'GET',member)).status,404);assert.equal(writes,2);
});
