import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {DatabaseSync} from 'node:sqlite';
import {apps,openPortal} from './dashboard/portal.mjs';
import {APPS} from './dashboard/site.mjs';
import {capacity,capacityAdvice,forecast,openCapacity,slope} from './dashboard/capacity.mjs';
import {compareReleases} from './dashboard/releases.mjs';
import {agenda} from './dashboard/agenda.mjs';
import {readExtension,readExtensions} from './dashboard/extensions.mjs';
import {readFleet} from './dashboard/fleet.mjs';
import {device,list as sessionList} from './dashboard/sessions.mjs';
import {readPosture} from './dashboard/posture.mjs';
import {searchBody,segments,versions} from './dashboard/vault.mjs';

const T=Date.parse('2026-12-30T12:00Z')/1000,DAY=86400,H=Math.floor(T/3600);
const memory=()=>new DatabaseSync(':memory:');

test('Portal · order and favourites are validated, versioned and survive a new application',()=>{
  const db=memory(),p=openPortal(db),ids=APPS.filter(a=>!a.optional).map(a=>a.id);
  for(const bad of [null,{},{revision:0,order:['x'],favourites:[]},{revision:0,order:[ids[0],ids[0]],favourites:[]},{revision:0,order:[],favourites:'x'},{order:[],favourites:[]}])assert.equal(p.change(bad),400);
  assert.equal(p.change({revision:0,order:[ids[2],ids[0]],favourites:[ids[1]]}),200);
  assert.equal(p.change({revision:0,order:[],favourites:[]}),409);
  const list=apps({view:null,choice:p.read(),now:T});
  assert.deepEqual(list.slice(0,3).map(a=>a.id),[ids[1],ids[2],ids[0]]);
  assert.equal(list.length,APPS.filter(a=>!a.optional).length);
  assert.ok(apps({view:{docker:{current:{at:T-999,items:[{name:'immich-server-1'}]}}},choice:p.read(),now:T}).some(a=>a.id==='immich'&&a.state==='unknown'));
  assert.ok(list.every(a=>a.state==='unknown'),'sem leitura não se diz que está em baixo');
  db.exec(`UPDATE pt_value SET body='{"order":["retirada"],"favourites":[]}'`);
  assert.deepEqual(p.read(),{order:[],favourites:[],revision:1});
});
test('Portal · states come from fresh evidence only',()=>{
  const view={docker:{current:{at:T-30,items:[{name:'pihole-1'}]}},edge:{at:T-60,probes:[{code:200,expected:200},{code:502,expected:404},{expected:200}]}};
  const state=(v,id)=>apps({view:v,choice:{order:[],favourites:[]},now:T}).find(a=>a.id===id).state;
  assert.deepEqual(['pihole','portainer','site0','site1','site2'].map(id=>state(view,id)),['running','down','up','down','down']);
  assert.equal(state({...view,docker:{current:{...view.docker.current,at:T-999}}},'pihole'),'unknown');
  assert.equal(state({...view,edge:{...view.edge,at:T-9999}},'site0'),'unknown');
});
test('Capacity · a trend ignores one large backup and never predicts far beyond what was seen',()=>{
  assert.equal(slope([{x:1,y:1}]),null);
  const hours=(days,free)=>Array.from({length:days*24},(_,i)=>({hour:H-days*24+i,disk:free(i/24)}));
  assert.equal(forecast(hours(10,()=>100),T).state,'insufficient');
  const down=forecast(hours(40,d=>100-d),T);
  assert.ok(Math.abs(down.perDay+1)<0.05&&Math.abs(down.full-60)<=3,JSON.stringify(down));
  const spike=forecast(hours(40,d=>100-(d>=39?30:0)),T);
  assert.equal(spike.full,null);
  assert.equal(forecast(hours(20,d=>1000-d),T).full,null);
});
test('Capacity · one reading per day, growth and disk ageing',()=>{
  const c=openCapacity(memory()),at=i=>T-(9-i)*DAY;
  const posture=i=>({at:at(i),stale:false,storage:[{name:'db',bytes:1e9+i*1e8}],disks:[{name:'sda',hours:100+i,wear:81,bad:i>5?4:1,temperature:40}],docker:[],hardware:null});
  for(let i=0;i<10;i++){c.record(posture(i));c.record({...posture(i),at:at(i)+60});}
  c.record(null);c.record({...posture(9),at:at(9)+120,stale:true});
  assert.equal(c.sizes().length,10);
  const v=capacity({hours:[],sizes:c.sizes(),disks:c.disks(),posture:null,now:T});
  assert.equal(v.databases[0].perMonth,3e9);
  const titles=capacityAdvice(v).map(a=>a.title);
  assert.ok(titles.some(t=>/mais setores/.test(t))&&titles.some(t=>/desgaste/.test(t))&&titles.some(t=>/cresce/.test(t)));
  assert.deepEqual(capacity({hours:[],sizes:c.sizes(),disks:[],posture:null,now:T+5*DAY}).databases,[],'uma base que deixou de ser medida não aparece como atual');
});
test('Releases · compares only with enough hours and leaves planned work out',()=>{
  const hours=Array.from({length:60},(_,i)=>({hour:H-60+i,cpu:i<40?10:30,ram:2,temperature:50})),changes=[{at:T-20*3600,name:'aegis-release-b'},{at:T-3600,name:'aegis-release-c'},{at:T-9,name:'site-1'}];
  const [last,first]=compareReleases({changes,hours,episodes:[{first:T-15*3600},{first:T-14*3600}],windows:[{start:T-14*3600,finish:T-13*3600}],now:T});
  assert.equal(last.enough,false);
  assert.deepEqual(first.metrics.map(m=>m.worse),[true,false,false]);
  assert.ok(first.incidents.before===0&&first.incidents.after>1&&first.incidents.after<1.5);
  assert.deepEqual(compareReleases({now:T}),[]);
});
test('Agenda · dates come from evidence, and no evidence is not up to date',()=>{
  const posture=readPosture({schema:1,at:T,checks:[{id:'a',area:'a',level:'ok',text:'x'}],containers:[{name:'velho',days:200},{name:'novo',days:3}],secrets:[{name:'Telegram',days:400},{name:'Outra',days:5}]},T);
  const list=agenda({posture,drills:{runs:[null,{state:'failed',at:T-DAY},{state:'passed',at:T-25*DAY}]},backup:{at:T-DAY},now:T}),by=id=>list.find(t=>t.id===id)?.state;
  assert.deepEqual([by('drill'),by('copy'),by('image.velho'),by('image.novo'),by('secret.Telegram'),by('secret.Outra')],['soon','ok','due',undefined,'due',undefined]);
  assert.equal(list[0].state,'due');
  assert.deepEqual(agenda({now:T}).map(t=>t.state),['unknown']);
});
test('Extensions · one broken collector never hides the others',()=>{
  const good={schema:1,name:'UPS',at:T-60,every:300,items:[{level:'ok',text:'Bateria a 100%'}]};
  assert.equal(readExtension(good,T).stale,false);
  assert.equal(readExtension({...good,at:T-900},T).stale,true);
  for(const bad of [null,{...good,schema:2},{...good,items:[]},{...good,items:[{level:'x',text:'a'}]},{...good,items:[{level:'ok',text:'a\u0007'}]},{...good,at:T+999},{...good,every:1},{...good,name:''}])assert.throws(()=>readExtension(bad,T));
  const dir=mkdtempSync(join(tmpdir(),'ext-'));
  try{
    writeFileSync(join(dir,'ups.json'),JSON.stringify(good));writeFileSync(join(dir,'mau.json'),'{');writeFileSync(join(dir,'.ups.json.tmp'),'x');writeFileSync(join(dir,'Outro.json'),'{}');writeFileSync(join(dir,'grande.json'),' '.repeat(70000));
    assert.deepEqual(readExtensions(dir,T).map(e=>[e.id,e.error]),[['grande','Ficheiro grande demais'],['mau','JSON inválido'],['ups',null]]);
  }finally{rmSync(dir,{recursive:true});}
  assert.deepEqual(readExtensions('/nao/existe',T),[]);
});
test('Posture · hardware and sizes are optional and bounded',()=>{
  const base={schema:1,at:T,checks:[{id:'a',area:'a',level:'ok',text:'x'}]};
  const old=readPosture(base,T);
  assert.deepEqual([old.storage,old.disks,old.docker,old.hardware],[[],[],[],null]);
  const v=readPosture({...base,storage:[{name:'db',bytes:5},{name:'x',bytes:-1}],disks:[{name:'sda',hours:1,wear:'3'},{name:'../x'}],hardware:{cpu:'c'.repeat(500),threads:4,drives:[{name:'sda',bytes:9,kind:'SSD'}]}},T);
  assert.deepEqual([v.storage.length,v.disks,v.hardware.cpu,v.hardware.threads],[1,[{name:'sda',hours:1,wear:null,bad:null,temperature:null}],null,4]);
});
test('Vault · paths, search text and versions cannot escape',()=>{
  assert.deepEqual(segments('a/b c'),['a','b c']);
  assert.deepEqual(segments(''),[]);
  for(const bad of ['../a','a/./b','a//b','/a','a\\b','a\u0000',['a'],'x'.repeat(2001)])assert.equal(segments(bad),null);
  const body=searchBody('ana&x',['50%_"<b>','fim']);
  assert.ok(body.includes('/files/ana%26x<')&&body.includes('%50\\%\\_&#34;&#60;b&#62;%')&&body.includes('<d:and>'));
  assert.equal(searchBody('a',['x']).includes('<d:and>'),false);
  const v=versions('<d:response><d:href>/remote.php/dav/versions/a/versions/7/</d:href></d:response><d:response><d:href>/remote.php/dav/versions/a/versions/7/100</d:href><d:getcontentlength>9</d:getcontentlength></d:response><d:response><d:href>/remote.php/dav/versions/a/versions/7/200</d:href></d:response>');
  assert.deepEqual(v,[{id:'200',at:200,bytes:null},{id:'100',at:100,bytes:9}]);
});
test('Fleet · a silent machine, a wrong clock or an old report never look healthy',()=>{
  const data={schema:1,at:T-20,cpu:5,memory:{total:100,used:40},disk:{total:100,free:50},temperature:40,uptime:10,threads:4,system:'Debian',kernel:'6',failed:0,reboot:false};
  const read=(d,o={})=>readFleet({schema:1,at:T-10,machines:[{name:'lab',error:null,data:d,...o}]},T).machines[0];
  assert.equal(read(data).state,'ok');
  for(const bad of [{failed:2},{reboot:true},{disk:{total:100,free:5}},{memory:{total:100,used:99}}])assert.equal(read({...data,...bad}).state,'review');
  assert.deepEqual([read(null,{error:'Sem ligação'}).state,read({...data,at:T-9000}).error],['unknown','O relógio da máquina está errado']);
  assert.equal(readFleet({schema:1,at:T-5000,machines:[{name:'lab',data:{...data,at:T-5000}}]},T).machines[0].state,'unknown');
  assert.equal(read({...data,cpu:'<b>',disk:{total:1,free:9},system:'a\u0000'}).data.disk,null);
  assert.deepEqual(readFleet({schema:1,at:T,machines:[{name:'../x'}]},T).machines,[]);
  assert.throws(()=>readFleet({schema:2},T));
});
test('Sessions · a device hint is short and never repeats what the browser sent',()=>{
  assert.equal(device('Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36'),'Chrome em Android');
  assert.equal(device('Mozilla/5.0 (Windows NT 10.0) Chrome/140 Safari/537 Edg/140'),'Edge em Windows');
  for(const x of [undefined,'','<script>',['a']])assert.equal(device(x),'Desconhecido');
  const s=new Map([['a',{expires:9,name:null,device:'x',start:1,seen:1,password:'segredo'}],['b',{expires:9,name:'ana',device:'y',start:1,seen:5}],['c',{expires:2,seen:3}]]);
  const out=sessionList(s,'a',5);
  assert.deepEqual(out.map(x=>[x.current,x.account]),[[true,null],[false,'ana']]);
  assert.equal(/segredo|"a"|"id"/.test(JSON.stringify(out)),false);
});
