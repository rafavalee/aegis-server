import test from 'node:test';
import assert from 'node:assert/strict';
import {assess} from './dashboard/shield.ts';
const now=1800000000;
const time=new Date(now*1000).toISOString();
const ok={measured:now,published:now,verified:true,timer:true,result:'success',history:[{full:true}]};
const ids=(dns='enabled',patch={},at=time)=>assess(dns,at,{...ok,...patch},now).map(i=>i.id);
test('fresh readings',()=>assert.deepEqual(ids(),[]));
test('pause is a review signal',()=>assert.deepEqual(ids('disabled'),['dns.disabled']));
test('missing feeds',()=>assert.deepEqual(assess(undefined,undefined,null,now).map(i=>i.id),['dns.unknown','backup.unknown']));
test('expired readings cannot claim a current failure',()=>assert.deepEqual(ids('disabled',{measured:now-3601,result:'failed'},'invalid'),['dns.unknown','backup.unknown']));
test('urgent first',()=>assert.deepEqual(ids('disabled',{verified:false,result:'failed',timer:false}),['backup.hash','backup.failed','dns.disabled','backup.timer']));
test('30h boundary',()=>{assert.deepEqual(ids('enabled',{published:now-108000}),[]);assert.deepEqual(ids('enabled',{published:now-108001}),['backup.age']);});
test('incomplete snapshot and unknown result',()=>assert.deepEqual(ids('enabled',{history:[],result:'unknown'}),['backup.coverage','backup.result']));
test('future measurement',()=>assert.deepEqual(ids('enabled',{measured:now+61}),['backup.unknown']));
test('no arbitrary source text in output',()=>assert.ok(!JSON.stringify(assess('secret',time,{...ok,result:'secret'},now)).includes('secret')));

import {initial,observe} from './dashboard/incidents.ts';
const read=(ledger,n=0,blocking='disabled',backup=ok)=>observe(ledger,{
  now:now+n,measuredAt:new Date((now+n)*1000).toISOString(),blocking,
  backup:backup && {...backup,measured:now+n}});
test('polling the same observation is idempotent',()=>{
  const a=read(initial);
  assert.deepEqual(read(a),a);
  assert.equal(read(a,15).rows[0].count,2);
});
test('missing DNS is not a resolution',()=>{
  const a=read(read(initial),15,'');
  assert.equal(a.rows[0].state,'uncertain');
  assert.equal(read(a,30,'enabled').rows[0].resolved,now+30);
});
test('old samples cannot resolve a more recent alert',()=>{
  assert.equal(read(read(initial,30),15,'enabled').rows[0].state,'uncertain');
});
test('unknown job result keeps failure pending',()=>{
  const a=read(initial,0,'enabled',{...ok,result:'failed'});
  const b=read(a,15,'enabled',{...ok,result:'unknown'});
  assert.equal(b.rows.find(r=>r.id==='backup.failed').state,'uncertain');
  assert.ok(read(b,30,'enabled').rows.every(r=>r.state==='resolved'));
});
test('parallel failures remain independent',()=>{
  const a=read(initial,0,'disabled',{...ok,verified:false});
  assert.equal(a.rows[0].id,'backup.hash');
  const b=read(a,15,'enabled',null);
  assert.deepEqual(b.rows.map(r=>r.state),['uncertain','resolved']);
});
test('retains the last 20 closed episodes and all open episodes',()=>{
  let a=initial;
  for(let n=0;n<51;n++)a=read(a,n,n%2?'enabled':'disabled');
  assert.equal(a.rows.length,21);
  assert.equal(a.rows[0].first,now+50);
});
test('no private fields retained',()=>{
  assert.ok(!JSON.stringify(read(initial,0,'disabled',{...ok,verified:false,secret:'PRIVATE'})).includes('PRIVATE'));
});
