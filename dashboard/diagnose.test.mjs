import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {diagnose,diagnoses,gaps,groups,patterns,ruleName} from './dashboard/diagnose.mjs';
import {openDiary} from './dashboard/diary.mjs';
import {due,localDay,weeklyText,writeReports} from './dashboard/reports.mjs';
import {analyse,digestSummary,reportText} from './dashboard/insights.mjs';
import {openShield} from './dashboard/shield-store.mjs';

const T=1_800_000_000;
let n=0;
const row=(id,first=T,extra={})=>({uid:'u'+n++,id,title:id,action:'ver',level:'review',first,state:'active',...extra});
const top=d=>[d.hypotheses[0]?.cause,d.hypotheses[0]?.strength];

test('Diagnosis · a shared tunnel explains the sites that failed with it',()=>{
  const d=diagnose([row('cf.tunnel.abc'),row('edge.http0',T+60),row('edge.http2',T+90)]);
  assert.deepEqual(top(d),['Túnel Cloudflare em baixo','forte']);
  assert.deepEqual(d.unexplained,[]);
});
test('Diagnosis · one site alone points at the application, not at the Internet',()=>{
  const d=diagnose([row('edge.http1'),row('edge.errors1')]);
  assert.deepEqual(top(d),['Falha na própria aplicação','forte']);
  assert.ok(!d.hypotheses.some(h=>/Internet|Túnel/.test(h.cause)));
});
test('Diagnosis · two of three sites leave evidence against a shared path',()=>{
  const d=diagnose([row('edge.http0'),row('edge.http1')]);
  assert.deepEqual(top(d),['Ligação à Internet ou túnel partilhado','fraca']);
  assert.equal(d.unexplained.length,2);
  assert.equal(diagnose([row('edge.http0'),row('edge.http1'),row('edge.http2')]).hypotheses[0].strength,'forte');
});
test('Diagnosis · independent causes at the same time stay separate',()=>{
  const d=diagnose([row('edge.http1'),row('backup.failed',T+30)]);
  assert.deepEqual(d.hypotheses.map(h=>h.cause).sort(),['Falha na própria aplicação','Problema no backup da Chérie']);
  assert.ok(d.hypotheses.every(h=>h.explains.length===1));
});
test('Diagnosis · a deploy explains container notices but not public sites',()=>{
  const changes=[{at:T-120,name:'aegis-release-20261229-x'}];
  const site=diagnose([row('edge.http0')],{changes});
  assert.ok(!site.hypotheses.some(h=>/AEGIS/.test(h.cause)));
  // Visto em produção: um pico numa loja um minuto depois de um deploy.
  const peak=diagnose([row('edge.peak2')],{changes:[{at:T-60,name:'aegis-release-20261229-x'}]});
  assert.deepEqual(peak.hypotheses.map(h=>h.cause),['Mais tráfego no site']);
  assert.equal(diagnose([row('docker.socket.x')],{changes}).hypotheses[0].cause,'Atualização do dashboard AEGIS');
  assert.equal(site.hypotheses[0].cause,'Falha na própria aplicação');
  const same=diagnose([row('docker.socket.portainer-1')],{changes:[{at:T,name:'portainer-1'}]});
  assert.deepEqual(top(same),['Alteração em containers','forte']);
  assert.equal(diagnose([row('docker.socket.x')],{changes:[{at:T-3600,name:'x'}]}).hypotheses.length,0);
});
test('Diagnosis · a restart needs a gap or a boot time close to the group',()=>{
  const rows=[row('edge.http0'),row('edge.http1'),row('edge.http2')];
  assert.deepEqual(top(diagnose(rows,{boot:T-300})),['O servidor parou ou reiniciou','forte']);
  assert.ok(!diagnose(rows,{boot:T-7200}).hypotheses.some(h=>/reiniciou/.test(h.cause)));
  const p=[1,2,null,null,null,3].map((cpu,i)=>({time:(T+i*300)*1000,cpu,ram:null}));
  assert.deepEqual(gaps(p),[[T+600,T+1500]]);
  assert.deepEqual(gaps([null,null,1,null].map((cpu,i)=>({time:i*300000,cpu}))),[]);
});
test('Diagnosis · an unknown notice stays unexplained and steps only read',()=>{
  const d=diagnose([row('access.peer.abc')]);
  assert.deepEqual([d.hypotheses.length,d.unexplained.length],[0,1]);
  const all=[...['edge.http0','edge.errors0','cf.tunnel.a','dns.disabled','backup.failed','access.ssh','access.collector'].map(i=>row(i))];
  for(const h of diagnose(all,{boot:T,changes:[{at:T,name:'x'}]}).hypotheses)for(const s of h.steps)
    assert.doesNotMatch(s,/\b(restart|start|stop|rm|kill|prune|enable|disable|rollback|deploy|tee)\b|>/,s);
});
test('Patterns · need repetition and more than chance',()=>{
  const e=(rule,first)=>({rule,first}),pairs=[1,2,3,4].flatMap(i=>[e('edge.http0',T+i*86400),e('edge.errors0',T+i*86400+60)]);
  assert.deepEqual(patterns(pairs).map(p=>[p.a,p.b,p.hits,p.total]),[['edge.http0','edge.errors0',4,4]]);
  assert.deepEqual(patterns(pairs.slice(0,4)),[]);
  const constant=Array.from({length:600},(_,i)=>e('edge.peak0',T+i*600));
  assert.deepEqual(patterns([...pairs,...constant]).filter(p=>p.b==='edge.peak0'),[]);
  assert.deepEqual(patterns([]),[]);
  assert.equal(patterns([1,2,3].flatMap(i=>[e('cf.tunnel.a'+i,T+i*86400),e('edge.http0',T+i*86400+9)]))[0].a,'cf.tunnel');
});
test('Groups · five minutes from the previous incident and open ones first',()=>{
  const rows=[row('a',T),row('b',T+290),row('c',T+580),row('d',T+2000,{state:'resolved'})];
  assert.deepEqual(groups(rows,T+3000).map(g=>g.length),[3,1]);
  assert.deepEqual(diagnoses(rows,{},T+3000).map(d=>d.open),[true,false]);
});
test('Diary · remembers episodes the ledger forgets, once, and survives reopening',()=>{
  const db=new DatabaseSync(':memory:'),diary=openDiary(db),r=row('edge.http0');
  diary.record([r],[{at:T,name:'x'}],T);
  diary.record([r],[{at:T,name:'x'}],T+30);
  diary.record([{...r,state:'resolved',resolved:T+90}],[],T+100);
  diary.record([],[],T+200);
  assert.deepEqual(openDiary(db).episodes().map(e=>[e.id,e.state,e.resolved]),[['edge.http0','resolved',T+90]]);
  assert.equal(diary.changes().length,1);
  diary.record([row('edge.http1',T+91*86400)],[],T+91*86400);
  assert.deepEqual(diary.episodes().map(e=>e.id),['edge.http1']);
});
test('Reports · one a day after 7h, one on Mondays, never rewritten',()=>{
  const diary=openDiary(new DatabaseSync(':memory:'));
  const at=s=>Date.parse(s)/1000,data=analyse({now:at('2026-12-28T08:00Z'),rows:[]});
  assert.deepEqual(due(diary,at('2026-12-28T06:30Z')),[]);
  assert.deepEqual(writeReports(diary,data,at('2026-12-28T08:00Z')).map(x=>x.kind),['diario','semanal']);
  assert.deepEqual(writeReports(diary,data,at('2026-12-28T23:00Z')),[]);
  assert.deepEqual(writeReports(diary,data,at('2026-12-29T07:00Z')).map(x=>x.kind),['diario']);
  assert.match(diary.report('diario','2026-12-29'),/Diagnóstico das últimas 24 horas/);
  assert.equal(diary.reports().length,3);
  assert.equal(localDay(at('2026-07-01T23:30Z')),'2026-07-02');
  assert.match(weeklyText([],T),/sem semana anterior completa/);
});
test('Intelligence · the daily report explains, Telegram still gets only numbers',()=>{
  const episodes=[row('edge.http1',T-600,{title:'segredo.pt · Sem resposta'})];
  const r=analyse({now:T,rows:episodes,episodes});
  assert.match(reportText(r),/Falha na própria aplicação \(possível\)/);
  assert.doesNotMatch(JSON.stringify(digestSummary(r)),/segredo|aplicação/);
  assert.equal(ruleName('edge.errors2'),'Respostas 5xx · site 3');
});
test('Shield · feeds the diary and keeps working without it',()=>{
  const s=openShield(':memory:');
  try{
    const read=(blocking,t)=>s.record({now:t,blocking,measuredAt:new Date(t*1000).toISOString(),backup:null});
    read('disabled',T);read('enabled',T+30);
    const e=s.diary().episodes().find(x=>x.id==='dns.disabled');
    assert.deepEqual([e.first,e.state],[T,'resolved']);
  }finally{s.close();}
});
