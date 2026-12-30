import {SITES} from './dashboard/site.mjs';
import {printable} from './dashboard/printable.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {availability,compare,csv,growth,periods,profile,trust} from './dashboard/periods.mjs';
import {monthBounds,monthlyText,weeklyText,writeReports} from './dashboard/reports.mjs';
import {createHostHistory} from './dashboard/host-history.mjs';
import {openDiary} from './dashboard/diary.mjs';
import {analyse} from './dashboard/insights.mjs';

const at=s=>Date.parse(s)/1000,now=at('2026-12-30T12:00Z'),H=Math.floor(now/3600);
const row=(age,o={})=>({hour:H-age,cpu:10,ram:3,disk:300,temperature:45,n:120,...o});
const make=(n,f=()=>({}))=>Array.from({length:n},(_,i)=>row(n-i,f(n-i)));

test('Periods · compares equal lengths and refuses half-measured ones',()=>{
  const r=compare(make(14*24,age=>({cpu:age<=7*24?20:10})),now,7),cpu=r.metrics.find(m=>m.id==='cpu');
  assert.deepEqual([cpu.now,cpu.old,cpu.change,r.trust],[20,10,10,'boa']);
  const few=compare(make(30),now,7);
  assert.deepEqual([few.trust,few.metrics[0].now],['insuficiente',null]);
  assert.equal(compare(make(7*24),now,7).metrics[0].change,null);
  assert.deepEqual([trust(0,10),trust(5,10),trust(9,10)],['insuficiente','parcial','boa']);
});
test('Periods · the profile follows Lisbon hours and says when it is too short',()=>{
  const p=profile(make(21*24,age=>({cpu:new Date((H-age)*3600000).getUTCHours()===4?80:5})),'cpu');
  assert.equal(p.ready,true);
  assert.deepEqual([p.byHour[4],p.byHour[5]],[80,5]);
  assert.equal(profile(make(5*24),'cpu').ready,false);
  assert.equal(profile([],'cpu').byHour[0],null);
});
test('Periods · a large sudden drop of free space is unusual, a steady one is not',()=>{
  assert.equal(growth(make(17*24,age=>({disk:300+age/24})),now).state,'normal');
  const jump=growth(make(17*24,age=>({disk:age<=20?280:300})),now);
  assert.deepEqual([jump.state,Math.round(jump.today)],['unusual',20]);
  assert.equal(growth(make(48),now).state,'insufficient');
});
test('Periods · availability merges overlaps and starts where records start',()=>{
  const e=(id,first,resolved)=>({id,first,resolved,level:'urgent'});
  const list=[e('edge.http0',now-7200,now-3600),e('edge.http0',now-5400,now-1800),e('edge.http2',now-3600,null)];
  const r=Object.fromEntries(availability(list,now-10*86400,now,now-2*86400).map(s=>[s.rule,s]));
  assert.deepEqual([r['edge.http0'].minutes,r['edge.http0'].times,r['edge.http1'].share,r['edge.http2'].minutes],[90,2,1,60]);
  assert.ok(Math.abs(r['edge.http0'].share-(1-5400/(2*86400)))<1e-9);
  assert.deepEqual(availability(list,now-10*86400,now,now-3600),[]);
});
test('Periods · the export has one line per hour and no text from devices',()=>{
  const lines=csv([row(1,{cpu:12.3456,temperature:null})]).trim().split('\r\n');
  assert.equal(lines.length,2);
  assert.match(lines[1],/;12,346;3;300;;120$/);
  assert.equal(periods({hours:[],episodes:undefined,since:null,now}).compare.length,3);
});
test('History · keeps hourly averages after the raw readings expire, and uses the old ones once',()=>{
  const dir=mkdtempSync(join(tmpdir(),'hours-')),file=join(dir,'host.sqlite'),base=Date.UTC(2026,11,1);
  const read=(ms,cpu)=>({measuredAt:new Date(ms).toISOString(),cpuPercent:cpu,memory:{used:1024**3},disk:{free:2*1024**3},temperature:40});
  try{
    const raw=new DatabaseSync(file);
    raw.exec('CREATE TABLE host_samples (ts INTEGER PRIMARY KEY, cpu REAL, ram REAL, disk REAL, temperature REAL) STRICT');
    for(let i=0;i<4;i++)raw.prepare('INSERT INTO host_samples VALUES (?,?,1,2,40)').run(base+i*600000,10*i);
    raw.close();
    const h=createHostHistory(file);
    h.record(read(base+3600000,50));h.record(read(base+7200000,90));
    assert.deepEqual(h.hours(400,base+7200000).map(r=>[r.cpu,r.n]),[[15,4],[50,1]]);
    h.record(read(base+30*86400000,20));h.record(read(base+30*86400000+3600000,20));
    assert.equal(h.read('7d',base+30*86400000).captured,1);
    assert.equal(h.hours(400,base+30*86400000).length,4);
    h.close();
    const again=createHostHistory(file);
    again.record(read(base+30*86400000+7200000,30));
    assert.equal(again.hours(400,base+31*86400000).length,5);
    again.close();
  }finally{rmSync(dir,{recursive:true,force:true});}
});
test('Reports · a month follows Lisbon time, including the summer change',()=>{
  const b=monthBounds(at('2026-11-05T10:00Z'));
  assert.deepEqual([new Date(b.from*1000).toISOString(),new Date(b.to*1000).toISOString()],['2026-09-30T23:00:00.000Z','2026-11-01T00:00:00.000Z']);
  assert.match(b.name,/outubro.*2026/);
  assert.match(monthBounds(at('2027-01-01T08:00Z')).name,/dezembro.*2026/);
});
test('Reports · monthly once, only with records, with gaps said out loud',()=>{
  const db=new DatabaseSync(':memory:'),diary=openDiary(db),t=at('2027-01-01T08:00Z'),data=analyse({now:t,rows:[]});
  assert.deepEqual(writeReports(diary,data,t).map(x=>x.kind),['diario']);
  db.prepare('INSERT INTO iq_episode VALUES (?,?,?,?,?,?,?)').run('u','edge.http0','x','y','urgent',at('2026-12-20T10:00Z'),at('2026-12-20T11:00Z'));
  assert.deepEqual(writeReports(diary,data,t+300).map(x=>x.kind),['mensal']);
  assert.deepEqual(writeReports(diary,data,t+600),[]);
  const text=diary.report('mensal','2027-01-01');
  assert.match(text,/Só há registo desde 20\/12\/2026/);
  assert.match(text.slice(text.indexOf(SITES[0])+SITES[0].length),/^: 99,6\d* %, 1 interrupção, 60 min/);
  assert.match(text,/Dados insuficientes/);
  assert.match(weeklyText(diary.episodes(),at('2026-12-28T08:00Z'),{since:at('2026-12-01T00:00Z')}),/Disponibilidade vista pelo Shield/);
  assert.match(monthlyText({episodes:[],hours:make(1500),since:0},now),/CPU: 10 %/);
});
test('Printable report · structure is kept and names cannot inject markup',()=>{
  const html=printable('# Relatório · x\n\n## Incidentes\n- a: <script>alert(1)</script> & "b"\n  - c\n\nFim.');
  assert.ok(html.includes('<h1>Relatório · x</h1>')&&html.includes('<h2>Incidentes</h2>')&&html.includes('<p>Fim.</p>'));
  assert.equal(html.match(/<li/g).length,2);
  assert.equal(/<script/i.test(html),false);
});
