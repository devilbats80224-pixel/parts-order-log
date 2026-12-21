import test from 'node:test';
import assert from 'node:assert/strict';
import {rootCertificates} from 'node:tls';
import {tlsOptions} from '../hosted/store.mjs';
test('production requires a configured CA and enforces full verification',()=>{
 for(const value of [undefined,'','not PEM'])assert.throws(()=>tlsOptions(value),/PARTS_STORE_CA_REQUIRED/);
 assert.equal(tlsOptions(rootCertificates[0]).rejectUnauthorized,true);
 assert.equal(tlsOptions(rootCertificates[0]).ca,rootCertificates[0]);
});
