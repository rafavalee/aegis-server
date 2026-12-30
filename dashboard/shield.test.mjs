import {SITES} from './dashboard/site.mjs';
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

import {dnsSample,slotUTC} from './dashboard/shield.ts';
const localRows=[{ip:'127.0.0.1',count:24}];
test('local-only screenshot',()=>assert.equal(dnsSample(24,localRows),'local'));
test('mixed client list',()=>assert.equal(dnsSample(25,[...localRows,{ip:'192.0.2.1',count:1}]),'other'));
test('incomplete or inconsistent rankings stay inconclusive',()=>{
  for(const total of [23,25,undefined]) assert.equal(dnsSample(total,localRows),'unknown');
  assert.equal(dnsSample(48,[...localRows,...localRows]),'unknown');
});
test('IPv6 loopback',()=>assert.equal(dnsSample(1,[{ip:'::1',count:1}]),'local'));
test('zero queries',()=>assert.equal(dnsSample(0,[]),'empty'));
test('UTC date visible across midnight',()=>assert.equal(slotUTC(Date.UTC(2026,11,17,0,5)/1000),'17/12 00:05'));

import {openShield,startShield} from './dashboard/shield-store.mjs';
import {piDashboard} from './dashboard/pihole.mjs';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
function dbPath(t){
  const dir=mkdtempSync(join(tmpdir(),'shield-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  return join(dir,'shield.sqlite');
}
const reading={now,blocking:'disabled',measuredAt:time,backup:ok};
test('SQLite persists across reopen, deduplicates and resolves once',t=>{
  const file=dbPath(t);
  let db=openShield(file);
  db.record(reading); db.close();
  db=openShield(file);db.record(reading);
  assert.equal(db.read().rows[0].count,1);
  db.record({...reading,now:now+5,blocking:'enabled',measuredAt:new Date((now+5)*1000).toISOString()});
  db.close(); db=openShield(file);db.record({...reading,now:now+10,blocking:undefined});
  assert.equal(db.read().rows[0].resolved,now+5);
  db.close();
});
test('disk and endpoint omit source payload',t=>{
  const file=dbPath(t),db=openShield(file);
  db.record({...reading,backup:{...ok,result:'failed',token:'PRIVATE_SYNTHETIC_VALUE'}});
  assert.ok(!JSON.stringify(db.read()).includes('PRIVATE_SYNTHETIC_VALUE'));
  db.close();assert.ok(!readFileSync(file).includes('PRIVATE_SYNTHETIC_VALUE'));
});
test('background collector runs without any HTTP client',async t=>{
  let samples=0;
  const service=startShield({file:dbPath(t),interval:10,clock:()=>now,dns:()=>{
    samples++;return {measuredAt:time,data:{blocking:{blocking:'disabled'}}};
  },backup:()=>ok});
  t.after(()=>service.close());
  await service.ready;
  for(let n=0;n<40 && samples<2;n++)await new Promise(r=>setTimeout(r,10));
  assert.ok(samples>=2);assert.equal(service.read().rows[0].count,1);
});
test('DNS outage does not block backup detection, stale collector fails closed',async t=>{
  let ts=now;
  const service=startShield({file:dbPath(t),clock:()=>ts,dns:()=>{throw Error('offline')},backup:()=>({...ok,result:'failed'})});
  t.after(()=>service.close());await service.ready;
  assert.deepEqual(service.read().issues.map(f=>f.id),['backup.failed','dns.unknown']);
  ts+=91; assert.equal(service.read(),null);
});
test('background DNS polling only requests authentication and blocking state',async()=>{
  const paths=[];
  const pi=piDashboard({password:async()=>'fixture',request:async url=>{
    paths.push(new URL(url).pathname);
    return Response.json(url.endsWith('/auth')?{session:{valid:true,sid:'test'}}:{blocking:'enabled'});
  }});
  await pi.filterState();await pi.filterState();
  assert.deepEqual(paths,['/api/auth','/api/dns/blocking','/api/dns/blocking']);
});

test('stable identifier, notes and acknowledgement survive restart',t=>{
  const file=dbPath(t);
  let db=openShield(file);
  db.record(reading);
  const id=db.read().rows[0].uid;
  assert.equal(db.change(id,{kind:'ack',revision:0},now+1),200);
  assert.equal(db.change(id,{kind:'note',revision:1,text:' teste '},now+2),200);
  db.close();db=openShield(file);db.record(reading);
  const r=db.read().rows[0];
  assert.equal(r.uid,id);assert.equal(r.state,'active');
  assert.equal(r.actions[1].text,'teste');assert.equal(r.actions[0].kind,'ack');
  db.close();
});
test('stale write and repeat acknowledgement rejected',t=>{
  const db=openShield(dbPath(t));t.after(()=>db.close());
  db.record(reading);const id=db.read().rows[0].uid;
  assert.equal(db.change(id,{kind:'ack',revision:0},now),200);
  assert.equal(db.change(id,{kind:'note',revision:0,text:'lost'},now),409);
  assert.equal(db.change(id,{kind:'ack',revision:1},now),409);
  assert.equal(db.change('missing',{kind:'ack',revision:0},now),404);
});
test('note limits and action validation',t=>{
  const db=openShield(dbPath(t));t.after(()=>db.close());db.record(reading);
  const id=db.read().rows[0].uid;
  for(const text of [' ','a'.repeat(501),null,42])assert.equal(db.change(id,{kind:'note',text,revision:0},now),400);
  assert.equal(db.change(id,{kind:'resolve',revision:0},now),400);
  for(let i=0;i<13;i++)assert.equal(db.change(id,{kind:'note',text:'ok',revision:i},now),i===12?409:200);
});
test('state changes recorded, recurrence gets new identity',t=>{
  const db=openShield(dbPath(t));t.after(()=>db.close());db.record(reading);
  const id=db.read().rows[0].uid;
  for(const [i,blocking] of [undefined,'enabled','disabled'].entries()){
    const n=now+i+1;
    db.record({...reading,now:n,blocking,measuredAt:new Date(n*1000).toISOString()});
  }
  const [fresh,closed]=db.read().rows;
  assert.equal(closed.uid,id);assert.notEqual(fresh.uid,id);
  assert.deepEqual(closed.events.map(e=>e.kind),['opened','uncertain','resolved']);
  assert.equal(db.change(id,{kind:'ack',revision:0},now+5),409);
});

import {inventory} from './dashboard/containers.ts';
const app={name:'example',socket:false,privileged:false,readonly:true,network:'other',user:'custom',restart:'no'};
test('container allowlist and normal state',()=>{
 const r=inventory({at:now,items:[{...app,Env:['PRIVATE']}]},now);
 assert.equal(r.findings.length,0);assert.ok(!JSON.stringify(r).includes('PRIVATE'));
});
test('incomplete or stale input is unknown',()=>{
 for(const v of [null,{at:now,items:[]},{at:now,items:[app,app]},{at:now-181,items:[app]}])
   assert.equal(inventory(v,now).findings[0].id,'docker.unknown');
});
test('configuration change is recorded only once',()=>{
 const a=inventory({at:now,items:[app]},now);
 const b={at:now+1,items:[{...app,readonly:false,network:'host'}]};
 const c=inventory(b,now+1,a.history);
 assert.match(c.history.changes[0].detail,/readonly/);
 assert.equal(inventory(b,now+1,c.history).history.changes.length,1);
});
test('Docker failure preserves acknowledgement and recovery closes episode',t=>{
 const db=openShield(dbPath(t)); t.after(()=>db.close());
 const feed=(time,items)=>db.record({...reading,blocking:'enabled',now:time,containers:items?{at:time,items}:null});
 feed(now,[{...app,socket:true}]);
 const uid=db.read().rows[0].uid;
 assert.equal(db.change(uid,{kind:'ack',revision:0},now),200);
 feed(now+1,null);assert.equal(db.read().rows[0].state,'uncertain');
 feed(now+2,[app]);const r=db.read().rows[0];
 assert.equal(r.uid,uid);assert.equal(r.state,'resolved');assert.equal(r.actions.length,1);
});
test('privileged container generates urgent finding',()=>{
 assert.equal(inventory({at:now,items:[{...app,privileged:true}]},now).findings[0].level,'urgent');
});

import {hosts,perimeter} from './dashboard/perimeter.ts';
const cloud=(status='healthy',at=now)=>({at,local:0,routes:Object.fromEntries(hosts.map(h=>[h,[{ref:'0123456789ab',status}]]))});
test('shared tunnel down creates one alert',()=>assert.equal(perimeter(cloud('down'),now).findings.length,1));
test('separate tunnels',()=>{
 const r=cloud('degraded');r.routes[hosts[2]][0].ref='aaaaaaaaaaaa';
 assert.equal(perimeter(r,now).findings.length,2);
});
test('old report and missing routes are unknown',()=>{
 const r=cloud();delete r.routes[hosts[1]];
 for(const v of [r,null,cloud('healthy',now-721)])assert.equal(perimeter(v,now).findings[0].id,'cf.unknown');
});
test('cloud failure stays uncertain during missing data',t=>{
 const db=openShield(dbPath(t)); t.after(()=>db.close());
 const feed=(time,cloud)=>db.record({...reading,blocking:'enabled',now:time,cloud});
 feed(now,cloud('down'));feed(now+1,null);assert.equal(db.read().rows[0].state,'uncertain');
 feed(now+2,cloud('healthy',now+2));assert.equal(db.read().rows[0].state,'resolved');
});
test('rejects unexpected status and removes API data',()=>{
 assert.equal(perimeter(cloud('invalid'),now).report,null);
 const r=cloud();r.routes[hosts[0]][0].origin='private';
 assert.ok(!JSON.stringify(perimeter(r,now)).includes('private'));
});

import {evaluateEdge} from './dashboard/edge.ts';
function edgeExample(at=now){
  return {at,end:at-300,probes:[200,404,200].map(expected=>({expected,code:expected,ms:20,series:[expected],failures:0})),
    traffic:[0,1,2].map(()=>({day:{requests:60,bytes:400,e4:0,e5:0},recent:{requests:50,bytes:300,e4:0,e5:0},spike:false,baseline:50,trend:[]})),
    waf:[{total:0,actions:{}},{total:0,actions:{}}]};
}
test('HTTP accepts gateway 404 and requires two misses',()=>{
  const r=edgeExample();
  assert.deepEqual(evaluateEdge(r,now).findings,[]);
  Object.assign(r.probes[0],{code:502,failures:1});
  assert.deepEqual(evaluateEdge(r,now).uncertain,['edge.http0']);
  r.probes[0].failures++;
  assert.equal(evaluateEdge(r,now).findings[0].level,'urgent');
  assert.equal(evaluateEdge(r,now+721).report,null);
});
test('Analytics outage cannot resolve spikes or 5xx',()=>{
  const r=edgeExample();
  r.traffic[2].recent.e5=5;
  r.traffic[2].spike=true;
  const step=(prev,x)=>observe(prev,{now:x.at,backup:ok,blocking:'enabled',measuredAt:time,edge:evaluateEdge(x,x.at)});
  const first=step(initial,r);
  assert.equal(first.rows.filter(x=>x.source==='edge').length,2);
  const partial=edgeExample(now+300);
  partial.traffic[2]={error:'indisponível'};
  const second=step(first,partial);
  assert.equal(second.rows.filter(x=>x.state==='uncertain').length,2);
  assert.equal(step(second,edgeExample(now+600)).rows.filter(x=>x.source==='edge'&&x.state==='resolved').length,3);
});

import {commonCause} from './dashboard/edge.ts';
test('Shared connector requires simultaneous failures and fresh matching routes',()=>{
  const r=edgeExample();
  const cloud={at:now,routes:Object.fromEntries(SITES.map(h=>[h,[{ref:'0123456789ab',status:'down'}]]))};
  r.probes[0].failures=2;
  assert.equal(commonCause(r,cloud),'');
  r.probes[1].failures=2;
  assert.match(commonCause(r,cloud),/Possível/);
  assert.doesNotMatch(commonCause(r,{...cloud,at:now-600}),/Possível/);
  cloud.routes[SITES[0]][0].ref='111111111111';
  assert.doesNotMatch(commonCause(r,cloud),/Possível/);
});

import {feed} from './dashboard/notify.mjs';
test('Notification feed excludes investigation notes, rule titles and Docker details',()=>{
  const v=feed({at:1,rows:[{uid:'abc',actions:[{text:'PRIVATE'}],title:'PRIVATE',note:'PRIVATE'}],
    docker:{changes:[{at:1,name:'app',detail:'PRIVATE'}]}});
  assert.equal(JSON.stringify(v).includes('PRIVATE'),false);
  assert.equal(v.changes[0].kind,'changed');
});

import {evaluateAccess} from './dashboard/access.mjs';
import {installAuth} from './dashboard/auth.mjs';
import {passwordHash} from './dashboard/password.mjs';
import {writeFileSync} from 'node:fs';
const accessSample=(at=now,n=5)=>({at,journal:{recent:n,events:[[at,'sshFail','SECRET']],partial:false,
  totals:{sshOK:0,sshFail:n,sudoOpen:0,sudoFail:0}},tail:{peers:[],changes:[]}});
test('Access · independent thresholds and redaction',()=>{
  const a=evaluateAccess(accessSample(),{recent:4},now);
  assert.deepEqual(a.findings.map(x=>x.id),['access.ssh']);
  assert.ok(!JSON.stringify(a).includes('SECRET'));
  assert.equal(evaluateAccess(accessSample(now,0),{recent:5},now).findings[0].id,'access.web');
});
test('Access · missing or older readings cannot close SSH incident',()=>{
  const s=openShield(':memory:');
  const read=(offset,accessData)=>{
    s.record({now:now+offset,accessData,active:0,blocking:'enabled',measuredAt:time,backup:ok});
    return s.read().rows.find(x=>x.id==='access.ssh');
  };
  try{
    const uid=read(0,accessSample()).uid;
    assert.equal(read(1,null).state,'uncertain');
    assert.equal(read(2,accessSample(now-10,0)).state,'uncertain');
    assert.equal(read(3,accessSample(now+3,0)).state,'resolved');
    assert.equal(read(4,accessSample(now+4,0)).uid,uid);
  }finally{s.close();}
});
test('Access · peer alerts expire after one hour with valid report',()=>{
  const r=accessSample(now,0);
  r.tail.changes.push({ref:'123456789abc',at:now,extra:'SECRET'});
  const v=evaluateAccess(r,{recent:0},now);
  assert.equal(v.findings[0].id,'access.peer.123456789abc');
  assert.ok(!JSON.stringify(v).includes('SECRET'));
  r.at+=3600;
  assert.equal(evaluateAccess(r,{recent:0},now+3600).findings.length,0);
});
test('Access · persisted dashboard failures and limited events',()=>{
  const dir=mkdtempSync(join(tmpdir(),'ax-')),file=join(dir,'test.sqlite');
  let s=openShield(file);
  try{
    for(let i=0;i<5;i++){s.audit('failed',now-i);s.audit('limited',now);}
    s.audit('SECRET',now);
    s.close();s=openShield(file);
    s.record({now,accessData:null,active:1,backup:ok,blocking:'enabled',measuredAt:time});
    assert.equal(s.read().access.web.events.length,6);
    assert.ok(s.read().rows.some(r=>r.id==='access.web'));
    s.record({now:now+601,accessData:null,active:1,backup:ok,blocking:'enabled',measuredAt:time});
    assert.equal(s.read().rows.find(r=>r.id==='access.web').state,'resolved');
  }finally{s.close();rmSync(dir,{recursive:true});}
});
test('Access · real password verifier, successful login, rejection and logout',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'auth-')),file=join(dir,'test.hash');
  try{
    const pw='temporary test passphrase';
    writeFileSync(file,await passwordHash(pw));
    const handlers={},events=[];
    const auth=installAuth({get(){},use(){},post(path,...args){handlers[path]=args.at(-1);}},
      null,'https://example.test',file,x=>events.push(x));
    let cookie;
    const res={status(n){this.code=n;return this;},type(){return this;},send(){},set(k,v){cookie=v;return this;},redirect(){}};
    await handlers['/login']({body:{password:'invalid'},headers:{}},res);
    assert.equal(res.code,401);
    await handlers['/login']({body:{password:pw},headers:{}},res);
    assert.equal(auth.active(),1);
    handlers['/logout']({headers:{cookie}},res);
    assert.equal(auth.active(),0);
    assert.deepEqual(events,['failed','login','logout']);
  }finally{rmSync(dir,{recursive:true});}
});

test('Access accepts simple peer names, omits names in Telegram',()=>{
  const r=accessSample(now,0);
  r.tail.peers=['Rafael','private.example'].map((host,i)=>({first:now,online:true,ref:'123456789ab'+i,host}));
  const report=evaluateAccess(r,{recent:0},now).report;
  assert.equal(report.tail.peers[0].host,'Rafael');
  assert.equal(report.tail.peers[1].host,null);
  assert.ok(!JSON.stringify(feed({rows:[],access:report,at:now})).includes('Rafael'));
});
test('Docker references match Telegram for current and removed names',()=>{
  const s=openShield(':memory:');
  try{
    for(const [i,name] of ['app','new-app'].entries()){
      s.record({now:now+i,containers:{at:now+i,items:[{...app,name}]},blocking:'enabled',measuredAt:time,backup:ok});
      assert.equal(s.read().dockerRefs.app,'a172cedc');
    }
  }finally{s.close();}
});

import {calendar,monitors} from './dashboard/overview.mjs';
import {DatabaseSync as CalendarDB} from 'node:sqlite';
function calendarTest(fn){
  const db=new CalendarDB(':memory:');
  try{fn(calendar(db),db);}finally{db.close();}
}
test('Calendar · a poll cannot inflate coverage; partial slots counted once',()=>calendarTest(write=>{
  for(const fine of [true,false,true,false]){
    const [day]=write(now,[],[],[{ok:fine}],()=>{});
    assert.equal(day.slots,1);
  }
  const [day]=write(now+300,[],[],[{ok:true}],()=>{});
  assert.equal(day.slots,2);assert.equal(day.gaps,1);
}));
test('Calendar · opening, escalation and resolution recorded only on transitions',()=>calendarTest(write=>{
  const active={uid:'a',state:'active',level:'review'};
  const urgent={...active,level:'urgent'};
  const closed={...urgent,state:'resolved'};
  for(const [a,b] of [[[],[active]],[[active],[urgent]],[[urgent],[urgent]],[[urgent],[closed]]])
    write(now,a,b,[],()=>{});
  const [d]=write(now,[closed],[closed],[],()=>{});
  assert.deepEqual([d.opened,d.urgent,d.closed,d.peak],[1,1,1,1]);
}));
test('Calendar · one failed write rolls back the transaction',()=>calendarTest((write,db)=>{
  assert.throws(()=>write(now,[],[],[],()=>{throw Error('test');}));
  assert.equal(db.prepare('SELECT count(*) n FROM shield_days').get().n,0);
}));
test('Calendar · 30-day retention and no invented days',()=>calendarTest(write=>{
  for(let i=0;i<32;i++)write(now+i*86400,[],[],[],()=>{});
  assert.equal(write(now+31*86400,[],[],[],()=>{}).length,30);
  assert.equal(write(now+33*86400,[],[],[],()=>{}).length,29);
}));
test('Calendar · daily summary contains only the previous observed UTC day',()=>{
  const d={day:Math.floor(now/86400)*86400,opened:2,closed:1,urgent:0,peak:2,slots:9,gaps:0,private:'SECRET'};
  const v={at:now,days:[d],rows:[],checks:[{key:'dns',ok:false}]};
  assert.equal(feed(v).summary,null);
  const out=feed({...v,at:now+86400});
  assert.equal(out.summary.opened,2);
  assert.deepEqual(out.incomplete,['dns']);
  assert.ok(!JSON.stringify(out).includes('SECRET'));
});
test('Overview · stale Telegram and partial SSH show as unavailable',()=>{
  const rows=monitors({now,measuredAt:time},[],null,null,null,{report:{at:now,journal:{partial:true}}},{at:now-151,state:'ready'});
  for(const key of ['relay','journal','tail','docker'])assert.equal(rows.find(c=>c.key===key).ok,false);
});
test('Overview · SQLite restart does not duplicate ongoing incident',()=>{
  const dir=mkdtempSync(join(tmpdir(),'overview-')),f=join(dir,'db');
  try{
    for(let i=0;i<2;i++){
      const s=openShield(f);
      try{
        s.record({now:now+i,blocking:'disabled',measuredAt:time,backup:ok});
        assert.equal(s.read().days[0].opened,1);
      }finally{s.close();}
    }
  }finally{rmSync(dir,{recursive:true});}
});

import {amend as review119} from './dashboard/cases.mjs';
test('Manual verdicts are limited to closed incidents and do not reopen them',()=>{
 const row={uid:'case',state:'active',actions:[]};
 const command={kind:'falsePositive',revision:0};
 assert.equal(review119({rows:[row]},'case',command,now).status,409);
 row.state='resolved';
 const {next}=review119({rows:[row]},'case',command,now);
 assert.equal(next.rows[0].state,'resolved');
 assert.equal(review119(next,'case',{...command,revision:1},now).status,409);
 assert.equal(review119(next,'case',{kind:'confirmed',revision:1},now).status,200);
});

import {summary as drillSummary} from './dashboard/drills.mjs';
test('Recovery · histórico sem campos privados',()=>{
  const t={seconds:4,age:10,state:'passed',stage:'private'};
  const r={at:100,state:'passed',tests:[t,t],seconds:9,path:'private'};
  const d=drillSummary({at:120,active:true,runs:Array(32).fill(r)},125);
  assert.equal(d.runs.length,30);
  assert.equal(d.runs[0].state,'passed');
  assert.equal(JSON.stringify(d).includes('private'),false);
  assert.deepEqual([4,5,1].map(n=>drillSummary({at:120,runs:[{...r,tests:Array(n).fill(t)}]},125).runs[0]?.tests.length),[4,undefined,undefined]);
});
test('Recovery · leitura antiga não confirma o temporizador',()=>{
  const d=drillSummary({at:120,runs:[],active:true,last:'passed'},600);
  assert.equal(d.active,null);
  assert.equal(d.last,'unknown');
});
test('Recovery · dados inválidos ou futuros',()=>{
  assert.equal(drillSummary({at:300,runs:[]},120),null);
  const d=drillSummary({at:120,runs:[null,{at:100,state:'passed',seconds:10,tests:[{},{}]}]},120);
  assert.equal(d.runs[0],null);
  assert.equal(d.runs[1].state,'unknown');
});

import {atmosphere} from './dashboard/atmosphere.mjs';
function atResponse(){return {sendStatus(n){this.code=n},status(n){this.code=n;return this},json(v){this.body=v}}}
test('Atmosphere: períodos fechados',async()=>{
 const r=atResponse();await atmosphere({params:{period:'365d'}},r);assert.equal(r.code,404);
});
test('Atmosphere: falha local',async()=>{
 const r=atResponse();await atmosphere({params:{period:'7d'}},r,async()=>{throw Error()});assert.equal(r.code,503);
});
test('Atmosphere: histórico com duas leituras',async()=>{
 const r=atResponse();await atmosphere({params:{period:'24h'}},r,async url=>({ok:true,json:async()=>url.endsWith('status')?{state:'online'}:{interval:60,rows:[{minuteUTC:1798551780,t:21.75,h:56.5,lightPct:15.6,valid:2,total:2}]}}));
 assert.equal(r.body.rows[0].t,21.75);
});

import {analyse,mean,trend,csv,local} from './dashboard/climate.ts';
const roomNow=Date.parse('2026-12-29T13:45:00Z')/1000;
const roomRow=(age,t=22,valid=2)=>({minuteUTC:roomNow-age,t,h:t===null?null:57,valid,total:2,lightPct:16});
test('Clima: início sem histórico e valores nulos',()=>{
 const s=analyse([],[],roomNow);assert.equal(s.delta,null);assert.equal(s.expected,0);assert.equal(s.hours.length,168);assert.equal(mean([roomRow(60,null,0)]),null)
});
test('Clima: ponderação e amostras perdidas',()=>{
 const rows=[roomRow(180,20),roomRow(60,29,1)];assert.equal(mean(rows),23);
 const a=analyse(rows,[],roomNow);assert.deepEqual([a.expected,a.valid,a.ok],[6,3,2])
});
test('Clima: compara apenas quartos de hora comuns',()=>{
 const a=analyse([],[roomRow(87300,19),roomRow(1800,26),roomRow(900,22)],roomNow);assert.equal(a.delta,3);assert.equal(a.pairs,1)
});
test('Clima: tendência e CSV',()=>{
 const r=Array.from({length:30},(_,i)=>roomRow((i+1)*60,i<15?22:21));assert.equal(trend(r,roomNow,'t'),1);assert.equal(trend([],roomNow,'h'),null);assert.match(csv(r,60),/;22;57;16;2;2/)
});
test('Clima: noite e mudança de hora em Lisboa',()=>{
 assert.equal(local(Date.parse('2026-03-29T01:00Z')/1000),'2026-03-29 02:00');
 assert.equal(analyse([],[roomRow(14*3600),roomRow(10*3600),roomRow(5*3600)],roomNow).night.length,2)
});

import {report,pattern} from './dashboard/room.ts';
const current137={ts:roomNow,t:22,h:57};
test('Atmosphere: sem dados ou telemetria antiga',()=>{
 assert.equal(report([],[],roomNow,null).live,null);
 assert.equal(report([],[],roomNow,{...current137,ts:roomNow-180}).live,null);
 assert.equal(report([],[],roomNow,current137).score,null)
});
test('Atmosphere: índice e mudança rápida',()=>{
 const rows=Array.from({length:30},(_,i)=>roomRow((i+1)*60,i<15?28:21));
 const r=report(rows,[],roomNow,current137);assert.equal(r.score,50);assert.equal(r.live.sharpT,true);
 assert.equal(report(rows.slice(0,14),[],roomNow,current137).score,null)
});
test('Atmosphere: saturação e ponto de orvalho',()=>{
 const r=report([],[],roomNow,{...current137,h:100});assert.ok(Math.abs(r.live.gap)<.01);assert.ok(r.live.advice.length>=2);
 assert.equal(report([],[],roomNow,{...current137,h:0}).live,null)
});
test('Atmosphere: referência horária robusta',()=>{
 const rows=[23,21,30,20].flatMap((t,i)=>Array.from({length:4},(_,j)=>roomRow(6300+i*86400-j*900,t,30)));
 assert.equal(pattern(rows,roomNow).t,2);assert.equal(pattern(rows.slice(0,12),roomNow).t,null)
});
test('Atmosphere: intervalos noturnos fechados',()=>{
 const night=Array.from({length:4},(_,j)=>roomRow(43200-j*900,20,30));
 assert.equal(report([],night,roomNow,null).sleep.pct,100);
 assert.equal(report([],night.slice(0,3),roomNow,null).sleep.pct,null)
});

test('Atmosphere: limites personalizados e horário diurno',()=>{
 const c=[1,70,5,7,10,14,24,27,42,70,0,0,0,4095];
 const rows=Array.from({length:30},(_,i)=>roomRow((i+1)*60));
 const r=report(rows,[roomRow(3600,22,30)],roomNow,current137,c);
 assert.equal(r.score,0);assert.equal(r.live.comfortable,false);assert.equal(r.sleep.n,1);
 assert.equal(analyse(rows,[],roomNow,c).ok,0)
});

import {deviceRoutes} from './dashboard/device.mjs';
test('Controlo: preview e origens externas sem escrita',async()=>{
 const original=process.env.AEGIS_PORT
 try{
  for(const [port,origin] of [['8111','https://local:8453'],['8110','https://local:8452']]){
   process.env.AEGIS_PORT=port
   let send
   deviceRoutes({get(){},post(path,parse,handler){send=handler}},{json(){}},origin)
   const result=await send({method:'POST',headers:{origin:port==='8110'?'https://other':origin},is:()=>true},{sendStatus:n=>n})
   assert.equal(result,403)
  }
 }finally{if(original===undefined)delete process.env.AEGIS_PORT;else process.env.AEGIS_PORT=original}
})

import {totpCode,totpStep,authRecord,base32} from './dashboard/totp.mjs';
const otpSecret='GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
test('Access · TOTP follows RFC 6238, allows 30 s drift and rejects reuse',()=>{
  assert.equal(base32(otpSecret).toString(),'12345678901234567890');
  assert.equal(totpCode(base32(otpSecret),1),'287082');
  assert.equal(totpStep(otpSecret,'287082',0,59_000),1);
  assert.equal(totpStep(otpSecret,'287082',0,89_000),1);
  assert.equal(totpStep(otpSecret,'287082',0,125_000),null);
  assert.equal(totpStep(otpSecret,'287082',1,59_000),null);
  assert.equal(totpStep(otpSecret,undefined,0,59_000),null);
  assert.equal(authRecord('aa:bb\n').secret,null);
  assert.equal(authRecord('aa:bb\ntotp:'+otpSecret+'\n').secret,otpSecret);
  assert.throws(()=>authRecord('aa:bb\ntotp:curto'));
});
test('Access · with MFA enabled the password alone is not enough and a code works once',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'aegis-mfa-'));
  const file=join(dir,'hash'),pw='fixture-password-long-enough';
  const record=await passwordHash(pw);
  writeFileSync(file,record);
  const handlers={},app={use(){},get(){},post:(path,...list)=>{handlers[path]=list.at(-1);}};
  installAuth(app,null,'https://aegis.test:8452',file);
  const login=async body=>{
    const res={code:0,body:'',set(){return this;},status(c){this.code=c;return this;},type(){return this;},send(b){this.body=b;return this;},redirect(c){this.code=c;return this;}};
    await handlers['/login']({body,headers:{}},res);
    return res;
  };
  assert.equal((await login({password:pw})).code,303);
  writeFileSync(file,record+'\ntotp:'+otpSecret+'\n');
  const refused=await login({password:pw});
  assert.equal(refused.code,401);
  assert.match(refused.body,/name="code"/);
  const code=totpCode(base32(otpSecret),Math.floor(Date.now()/30000));
  assert.equal((await login({password:pw,code:code.slice(0,3)+' '+code.slice(3)})).code,303);
  assert.equal((await login({password:pw,code})).code,401);
});
