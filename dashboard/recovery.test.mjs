import test from 'node:test';
import assert from 'node:assert/strict';
import {summarize} from './dashboard/recovery.mjs';
const now=1800000000;
const digest='a'.repeat(64);
const data={measured:now,timer:true,result:'success',archive:{bytes:45000,digest,verified:true,published:now},
 count:1,snapshots:[{id:'a114dfcc',at:now,full:true,paths:['private']}]};
test('only confirm matching PC receipts, omit paths and hash',()=>{
 const r=summarize(data,{at:now,digest},now);
 assert.equal(r.pc,now);
 assert.deepEqual(r.alerts,[]);
 assert.doesNotMatch(JSON.stringify(r),/private|aaaaaaa/);
 assert.equal(summarize(data,{at:now,digest:'b'.repeat(64)},now).pc,null);
 assert.equal(summarize(data,null,now).pc,null);
});
test('stale report and stale archive',()=>assert.equal(summarize(data,null,now+31*3600).alerts.length,2));
test('corrupt export and failed job',()=>{
 const r=summarize({...data,result:'failed',archive:{...data.archive,verified:false}},{at:now,digest},now);
 assert.equal(r.pc,null);
 assert.equal(r.alerts.length,2);
});
test('invalid input',()=>assert.throws(()=>summarize({...data,count:0},null,now)));
