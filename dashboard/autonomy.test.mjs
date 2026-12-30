import {SITE_CONTAINERS} from './dashboard/site.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {notices,openAutonomy,plan,RULES} from './dashboard/autonomy.mjs';

// Os nomes vêm de site.mjs: os testes têm de passar em qualquer instalação.
const [,second,third]=SITE_CONTAINERS.map(r=>r.source.slice(1).replaceAll('\\',''));
const T=1_800_000_000,NAMES=[third+'-gateway-1','cherie-db-1',second+'-1','x-tunnel-1','pihole-pihole-1'];
const row=(id,age=1200,extra={})=>({uid:id+age,id,title:id,first:T-age,state:'active',level:'urgent',...extra});
const decide=(rows,extra={})=>plan({rows,containers:NAMES,at:T,now:T,...extra});
const one=(rows,extra)=>{const [d]=decide(rows,extra);return [d?.verdict,d?.action??null];};

test('Autonomy · one failing site is restarted by name, after the wait',()=>{
  assert.deepEqual(one([row('edge.http2')]),['faria','sudo docker restart '+third+'-gateway-1']);
  assert.equal(one([row('edge.http2',300)])[0],'espera');
  assert.equal(one([row('edge.http2',300)],{settings:{site:{enabled:true,minutes:5}}})[0],'faria');
  assert.deepEqual(decide([row('edge.http2')],{settings:{site:{enabled:false}}}),[]);
});
test('Autonomy · a stopped container is found in the recent changes',()=>{
  const gone={containers:NAMES.slice(1),changes:[{at:T-900,name:third+'-gateway-1'},{at:T-900,name:'cherie-db-1'}]};
  assert.deepEqual(one([row('edge.http2')],gone),['faria','sudo docker restart '+third+'-gateway-1']);
  assert.match(decide([row('edge.http2')],gone)[0].reason,/parado/);
  assert.equal(one([row('edge.http2')],{...gone,changes:[{at:T-90000,name:third+'-gateway-1'}]})[0],'recusa');
  assert.equal(one([row('edge.http2')],{...gone,changes:[...gone.changes,{at:T-800,name:third+'-gateway-2'}]})[0],'recusa');
  assert.deepEqual(one([row('edge.http2')],{changes:[{at:T-900,name:third+'-gateway-0'}]}),['faria','sudo docker restart '+third+'-gateway-1']);
});
test('Autonomy · never acts on doubt, shared causes, recent changes or a fresh boot',()=>{
  assert.equal(one([row('edge.http2',1200,{state:'uncertain'})])[0],'recusa');
  const shared=decide([row('cf.tunnel.a'),row('edge.http2')]);
  assert.deepEqual(shared.map(d=>[d.rule,d.verdict]),[['tunnel','faria'],['site','recusa']]);
  assert.equal(one([row('edge.http2')],{changes:[{at:T-60,name:'x'}]})[0],'espera');
  assert.equal(one([row('edge.http2')],{boot:T-300})[0],'espera');
  assert.equal(one([row('edge.http2')],{at:T-600})[0],'recusa');
  assert.equal(one([row('edge.http2')],{containers:null})[0],'recusa');
  assert.deepEqual(decide([row('edge.http2',1200,{state:'resolved'}),row('access.ssh')]),[]);
});
test('Autonomy · unknown or ambiguous targets and databases are refused',()=>{
  assert.equal(one([row('edge.http0')])[0],'recusa');
  assert.equal(one([row('edge.http2')],{containers:[third+'-1',third+'-2']})[0],'recusa');
  assert.equal(one([row('edge.http2')],{containers:[third+'-db-1']})[0],'recusa');
});
test('Autonomy · stops asking after the daily limit',()=>{
  const action='sudo docker restart '+third+'-gateway-1',log=[1,2].map(i=>({verdict:'faria',action,uid:'o'+i,at:T-i*3600}));
  assert.equal(one([row('edge.http2')],{log})[0],'recusa');
  assert.equal(one([row('edge.http2')],{log:log.map(l=>({...l,at:T-2*86400}))})[0],'faria');
});
test('Autonomy · logs each decision once and measures what resolved alone',()=>{
  const a=openAutonomy(new DatabaseSync(':memory:')),r=row('edge.http2'),input={containers:NAMES,at:T,now:T};
  a.run({...input,rows:[r]});a.run({...input,rows:[r],now:T+30,at:T+30});
  a.run({...input,rows:[{...r,state:'resolved',resolved:T+300}],now:T+330,at:T+330});
  const v=a.view(T+340);
  assert.deepEqual([v.log.length,v.stats.would,v.stats.alone,v.stats.median,v.stale],[1,1,1,300,false]);
  assert.equal(a.view(T+9999).stale,true);
});
test('Autonomy · settings are validated and versioned',()=>{
  const a=openAutonomy(new DatabaseSync(':memory:')),ok={enabled:false,minutes:20,revision:0};
  assert.deepEqual([a.change('site',ok),a.change('site',ok),a.change('nada',ok),a.change('dns',{...ok,minutes:1}),a.change('dns',{...ok,enabled:1})],[200,409,404,400,400]);
  assert.deepEqual(a.view(T).rules.find(r=>r.id==='site'),{id:'site',name:RULES[0].name,limit:2,enabled:false,minutes:20,revision:1,hours:null});
});
test('Autonomy · the module has no way to run anything',()=>{
  for(const f of ['autonomy.mjs','diagnose.mjs','diary.mjs','reports.mjs'])
    assert.doesNotMatch(readFileSync(new URL('./dashboard/'+f,import.meta.url),'utf8'),/child_process|node:net|fetch\(|docker\.sock\b/,f);
});
test('Notices · one list, newest first, with a read mark that only moves forward',()=>{
  const list=notices({now:T,episodes:[{first:T-500,title:'A',level:'urgent',resolved:T-100},{first:T-9*86400,title:'B',level:'review',resolved:null}],
    log:[{at:T-200,verdict:'faria',title:'A'}],reports:[{kind:'diario',at:T-50}],
    inventory:{devices:[{id:1,name:'TV'}],events:[{kind:'novo',device:1,at:T-10},{kind:'presente',device:1,at:T-5}]}});
  assert.deepEqual(list.map(i=>i.view),['link','intel','pihole','autonomy','pihole']);
  const a=openAutonomy(new DatabaseSync(':memory:'));
  assert.deepEqual([a.see(T,T),a.see(T-50,T),a.seen(),a.see(T+99,T),a.see('x',T)],[true,true,T,false,false]);
});
