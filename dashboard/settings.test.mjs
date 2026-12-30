import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {during,filterFeed,isQuiet,openSettings,serviceOf} from './dashboard/settings.mjs';
import {openAutonomy,plan} from './dashboard/autonomy.mjs';
import {diskGrowth,restarts,webTrends} from './dashboard/trends.mjs';
import {analyse} from './dashboard/insights.mjs';
import {diagnose,ruleName} from './dashboard/diagnose.mjs';
import {openShield} from './dashboard/shield-store.mjs';

const at=s=>Date.parse(s)/1000,T=at('2026-12-30T12:00Z');
const open=()=>{const db=new DatabaseSync(':memory:');return {db,s:openSettings(db)};};
const good={revision:0,muted:['docker'],quiet:{from:23,to:8},suspended:false};

test('Settings · validated, versioned and safe when empty or broken',()=>{
  const {db,s}=open();
  assert.deepEqual(s.read(),{muted:[],quiet:null,suspended:false,off:[],services:[],always:[],revision:0});
  for(const bad of [null,{},{...good,muted:['x']},{...good,muted:['docker','docker']},{...good,muted:['__proto__']},{...good,quiet:{from:23,to:23}},{...good,quiet:{from:24,to:1}},{...good,suspended:1},{...good,services:['x']},{...good,services:['site:0','site:0']},{...good,off:['core']},{...good,off:['vault','vault']},{...good,always:['x']},{...good,muted:null}])
    assert.equal(s.change(bad),400);
  assert.equal(s.change(good),200);
  assert.equal(s.change(good),409);
  assert.deepEqual(s.read(),{...good,off:[],services:[],always:[],revision:1});
  assert.equal(s.change({...good,revision:1,off:['vault']}),200);
  assert.equal(s.change({...good,revision:2}),200);
  assert.deepEqual(s.read().off,['vault'],'um pedido antigo não volta a ligar um módulo');
  assert.equal(s.change({...good,revision:3,always:['dns','docker'],muted:['docker']}),200);
  assert.deepEqual(s.read().always,['dns'],'uma área silenciada não tem prioridade');
  db.exec("UPDATE st_value SET body='{'");
  assert.equal(s.read().quiet,null);
});
test('Settings · quiet hours cross midnight and follow Lisbon in summer',()=>{
  const night={from:23,to:8};
  assert.deepEqual(['2026-12-30T22:59Z','2026-12-30T23:00Z','2026-12-31T07:59Z','2026-12-31T08:00Z'].map(t=>isQuiet(night,at(t))),[false,true,true,false]);
  assert.equal(isQuiet(night,at('2026-07-01T22:30Z')),true);
  assert.equal(isQuiet({from:1,to:6},at('2026-12-30T03:00Z')),true);
  assert.equal(isQuiet(null,T),false);
});
test('Settings · maintenance ends by itself, one at a time',()=>{
  const {s}=open();
  for(const bad of [{},{minutes:5,note:''},{minutes:481,note:''},{minutes:60,note:'a\nb'},{minutes:60}])assert.equal(s.maintain(bad,T),400);
  assert.equal(s.maintain({stop:true},T),409);
  assert.equal(s.maintain({minutes:60,note:' disco novo '},T),200);
  assert.equal(s.maintain({minutes:60,note:''},T+5),409);
  assert.equal(s.current(T+3599).note,'disco novo');
  assert.equal(s.current(T+3600),null);
  assert.equal(s.maintain({minutes:60,note:''},T+4000),200);
  assert.equal(s.maintain({stop:true},T+4100),200);
  assert.equal(s.current(T+4101),null);
  assert.ok(during(s.windows(),T+10));
});
test('Settings · planned maintenance starts alone, cannot overlap and can be cancelled',()=>{
  const {s}=open(),plan={minutes:60,note:'disco',start:T+86400};
  assert.equal(s.maintain(plan,T),200);
  assert.equal(s.current(T),null);
  assert.equal(s.current(T+86400+10).note,'disco');
  assert.equal(s.maintain({...plan,start:T+86400+1800},T),409);
  assert.equal(s.maintain({minutes:60,note:''},T),200);
  for(const start of [T-3600,T+91*86400,1.5,'x',null])assert.equal(s.maintain({...plan,start},T),400);
  const id=s.windows().find(w=>w.start>T).id;
  assert.equal(s.maintain({cancel:id},T),200);
  assert.equal(s.maintain({cancel:id},T),409);
  assert.equal(s.maintain({cancel:s.current(T).id},T),409,'uma em curso termina-se, não se desmarca');
});
test('Settings · Telegram holds only what is not urgent',()=>{
  const row=(id,level,state='active')=>({uid:id+level+state,id,level,state});
  const feed={rows:[row('dns.disabled','urgent'),row('docker.socket.x','review'),row('access.devices','review'),row('access.devices','review','resolved')],changes:[{at:1}]};
  const ids=(s,m,t=T)=>filterFeed(feed,s,m,t).rows.map(r=>r.uid);
  const base={muted:[],quiet:null,suspended:false};
  assert.equal(ids(base,null).length,4);
  assert.deepEqual(ids({...base,muted:['docker']},null),['dns.disabledurgentactive','access.devicesreviewactive','access.devicesreviewresolved']);
  assert.equal(filterFeed(feed,{...base,muted:['docker']},null,T).changes.length,0);
  assert.deepEqual(ids(base,{id:1}),['dns.disabledurgentactive']);
  assert.deepEqual(ids({...base,quiet:{from:11,to:13}},null),['dns.disabledurgentactive']);
  assert.equal(filterFeed(feed,null,null,T),feed);
  assert.deepEqual(ids({...base,services:['container:x']},null),['dns.disabledurgentactive','access.devicesreviewactive','access.devicesreviewresolved']);
  const night={...base,quiet:{from:11,to:13},always:['docker']};
  assert.deepEqual(ids(night,null),['dns.disabledurgentactive','docker.socket.xreviewactive']);
  assert.deepEqual([filterFeed(feed,night,null,T).changes.length,filterFeed(feed,night,{id:1},T).changes.length],[1,0]);
  assert.deepEqual(ids(night,{id:1}),['dns.disabledurgentactive'],'a manutenção retém também o que tem prioridade');
  assert.deepEqual(ids({...night,services:['container:x']},null),['dns.disabledurgentactive']);
  assert.deepEqual(['edge.errors1','docker.socket.a.b','edge.partial','dns.disabled'].map(serviceOf),['site:1','container:a.b',null,null]);
});
test('Settings · a delivery is recorded once',()=>{
  const {s}=open();
  s.delivered({last:T,count:4});s.delivered({last:T,count:4});s.delivered({last:T+60,count:5});s.delivered(undefined);s.delivered({last:null,count:1});
  assert.deepEqual(s.deliveries().map(d=>d.total),[5,4]);
});
test('Autonomy · suspension, maintenance and hours stop a decision',()=>{
  const row={uid:'u',id:'dns.disabled',title:'x',state:'active',first:T-7200,last:T},base={rows:[row],containers:['pihole-1'],at:T,now:T};
  assert.equal(plan(base)[0].verdict,'faria');
  assert.deepEqual(plan({...base,suspended:true}),[]);
  assert.match(plan({...base,maintenance:{id:1}})[0].reason,/manutenção/);
  assert.match(plan({...base,settings:{dns:{hours:{from:1,to:6}}}})[0].reason,/das 1 h às 6 h/);
  assert.equal(plan({...base,settings:{dns:{hours:{from:8,to:23}}}})[0].verdict,'faria');
  const a=openAutonomy(new DatabaseSync(':memory:')),body={revision:0,enabled:true,minutes:30};
  for(const hours of [{from:1,to:1},{from:-1,to:2},'x',{}])assert.equal(a.change('dns',{...body,hours}),400);
  assert.equal(a.change('dns',{...body,hours:{from:1,to:6}}),200);
  assert.equal(a.change('dns',{...body,revision:1}),200);
  assert.deepEqual(a.view(T).rules.find(r=>r.id==='dns').hours,{from:1,to:6});
  assert.equal(a.change('dns',{...body,revision:2,hours:null}),200);
  assert.equal(a.view(T).rules.find(r=>r.id==='dns').hours,null);
});
test('Trends · errors, latency and restarts need a clear change',()=>{
  const edge=(e5,old,p95,before)=>({traffic:[{day:{e5},previous:{e5:old}}],probes:[{stats:{n:280,p95},previous:{n:280,p95:before}}]});
  assert.equal(webTrends(edge(30,5,100,100)).length,1);
  assert.equal(webTrends(edge(9,0,100,100)).length,0);
  assert.equal(webTrends(edge(0,0,400,200)).length,1);
  assert.equal(webTrends(edge(0,0,260,200)).length,0);
  assert.deepEqual([webTrends(null),webTrends({traffic:[{error:'x'}]})],[[],[]]);
  assert.equal(restarts({stale:false,containers:[{name:'a',restarts:3},{name:'b',restarts:1}]}).length,1);
  assert.equal(restarts({stale:true,containers:[{name:'a',restarts:9}]}).length,0);
  assert.equal(diskGrowth({state:'unusual',today:12.34,usual:1}).length,1);
});
test('Intelligence · planned work is marked, and extra signals reach the suggestions',()=>{
  const episodes=[{id:'edge.http0',uid:'a',title:'x',first:T-600,resolved:T-300,state:'resolved'}];
  const r=analyse({now:T,rows:episodes,episodes,windows:[{start:T-900,finish:T,note:'disco'}],extra:[{level:'review',title:'sinal',action:'y'}]});
  assert.equal(r.diagnoses[0].maintenance,'disco');
  assert.ok(r.suggestions.some(s=>s.title==='sinal'));
  assert.equal(analyse({now:T,rows:episodes,episodes}).diagnoses[0].maintenance,null);
});
test('Diagnosis · incomplete site data is named and is not a site failure',()=>{
  const d=diagnose([{id:'edge.partial',title:'Analytics incompleto',first:T,state:'active'}]);
  assert.equal(d.hypotheses[0].cause,'Dados incompletos dos sites');
  assert.equal(ruleName('edge.partial'),'Dados parciais dos sites');
});
test('Shield · works with the settings tables in place',()=>{
  const s=openShield(':memory:');
  try{assert.equal(s.settings().read().revision,0);assert.equal(s.settings().change({...good}),200);}finally{s.close();}
});
