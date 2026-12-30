import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {networkFindings,openInventory,readNeighbors,readRouter} from './dashboard/inventory.mjs';
import {days,vendorTotals,week} from './dashboard/presence.mjs';
import {confidence,duplicates,guessType,localHour,routine} from './dashboard/devices.mjs';
import {canvas,place,serviceName} from './dashboard/netmap.mjs';
import {openShield} from './dashboard/shield-store.mjs';

const T=1_800_000_000,TV='a'.repeat(12),PHONE='b'.repeat(12),HOST='c'.repeat(12),OTHER='d'.repeat(12);
const near=(at,...devices)=>readNeighbors({at,devices:[{ref:HOST,ips:['192.168.50.9'],confirmed:0,seen:0,self:true},...devices]},at);
const tv=(extra={})=>({ref:TV,end:'02',ips:['192.168.50.20'],confirmed:5,seen:5,...extra});
const open=()=>{const db=new DatabaseSync(':memory:');return {db,nx:openInventory(db)};};
const find=(view,name)=>view.devices.find(d=>d.end===name);

test('Inventory · a changed address keeps the same device',()=>{
  const {nx}=open();
  nx.observe({neighbors:near(T,tv())},T);
  nx.observe({neighbors:near(T+60,tv({ips:['192.168.50.77']}))},T+60);
  const view=nx.snapshot(T+60);
  assert.equal(view.devices.length,2);
  assert.deepEqual(find(view,'02').ips,['192.168.50.77','192.168.50.20']);
});
test('Inventory · an old ARP entry never counts as present',()=>{
  const {nx}=open();
  nx.observe({neighbors:near(T,tv({confirmed:7200,seen:3600}))},T);
  assert.equal(find(nx.snapshot(T),'02').state,'antiga');
  nx.observe({neighbors:near(T+60,tv({confirmed:7200,seen:600}))},T+60);
  assert.equal(find(nx.snapshot(T+60),'02').state,'estimada');
  nx.observe({neighbors:near(T+120,tv())},T+120);
  assert.equal(find(nx.snapshot(T+120),'02').state,'confirmada');
});
test('Inventory · a stopped source reports no data instead of absence',()=>{
  const {db,nx}=open();
  nx.observe({neighbors:near(T,tv())},T);
  for(let i=1;i<60;i++)nx.observe({neighbors:null},T+i*60);
  const view=nx.snapshot(T+3540);
  assert.equal(find(view,'02').state,'sem_dados');
  assert.equal(view.sources.find(s=>s.source==='vizinhos').fresh,false);
  assert.equal(db.prepare('SELECT sum(samples) AS n FROM nx_hour').get().n,2);
});
test('Inventory · Pi-hole confirms by current address and never creates duplicates',()=>{
  const {nx}=open();
  const lan=[{ip:'192.168.50.20',name:'tv-sala',last:T-30},{ip:'192.168.50.200',name:'outro',last:T-30}];
  nx.observe({neighbors:near(T,tv({confirmed:null,seen:null})),lan},T);
  const view=nx.snapshot(T);
  assert.equal(view.devices.length,2);
  assert.deepEqual([find(view,'02').name,find(view,'02').state],['tv-sala','confirmada']);
});
test('Inventory · coverage compares the router list with 24 hours of observation',()=>{
  const {nx}=open();
  const router=readRouter({at:T-100,devices:[{ref:TV,end:'02',name:'TV'},{ref:HOST},{ref:PHONE,end:'03',name:'Telemóvel'}]},T);
  nx.observe({neighbors:near(T,tv()),router},T);
  const view=nx.snapshot(T);
  assert.deepEqual({...view.coverage,missing:view.coverage.missing.length},{total:3,seen:2,at:T-100,missing:1});
  assert.equal(find(view,'03').state,'nunca');
  assert.equal(find(view,'02').name,'TV');
});
test('Inventory · Tailscale and MQTT can say offline, and stay apart from physical devices',()=>{
  const {nx}=open();
  const tail={at:T,peers:[{ref:PHONE,host:'telefone',online:true},{ref:OTHER,host:'pc',online:false}]};
  nx.observe({neighbors:near(T),tail,room:'online'},T);
  const state=Object.fromEntries(nx.snapshot(T).devices.map(d=>[d.name,[d.kind,d.state]]));
  assert.deepEqual(state['telefone · BBBB'],['tailnet','confirmada']);
  assert.deepEqual(state['pc · DDDD'],['tailnet','offline']);
  assert.deepEqual(state['ESP32 · quarto'],['sensor','confirmada']);
});
test('Inventory · only devices first seen after the start are new',()=>{
  const {nx}=open();
  nx.observe({neighbors:near(T,tv())},T);
  nx.observe({neighbors:near(T+90000,tv(),{ref:PHONE,end:'03',private:true,ips:[],confirmed:1,seen:1})},T+90000);
  const view=nx.snapshot(T+90000);
  assert.deepEqual([find(view,'02').isNew,find(view,'03').isNew],[false,true]);
});
test('Inventory · survives reopening and rejects malformed reports',()=>{
  const {db,nx}=open();
  nx.observe({neighbors:near(T,tv())},T);
  const again=openInventory(db);
  again.observe({neighbors:near(T+60,tv())},T+60);
  assert.equal(again.snapshot(T+60).devices.length,2);
  assert.equal(readNeighbors({at:T+999,devices:[]},T),null);
  assert.equal(readNeighbors({at:T,devices:[{ref:'<script>'}]},T).devices.length,0);
  assert.equal(readRouter({at:T,devices:[]},T),null);
});
test('Inventory · router names follow the device and update by themselves',()=>{
  const {nx}=open();
  nx.observe({neighbors:near(T,tv({name:'Sala-TV'}))},T);
  nx.observe({neighbors:near(T+60,tv({name:'Cozinha-TV',ips:['192.168.50.77']}))},T+60);
  assert.equal(find(nx.snapshot(T+60),'02').name,'Cozinha-TV');
  nx.observe({neighbors:near(T+120,tv())},T+120);
  assert.equal(find(nx.snapshot(T+120),'02').name,'Cozinha-TV');
});
const run=(nx,from,to,list)=>{for(let t=from;t<=to;t+=60)nx.observe({neighbors:near(t,...list(t))},t);};
const kindsOf=(nx,t)=>nx.snapshot(t).events.map(e=>e.kind).reverse();
test('Inventory · a manual name and trust survive discovery, time and stale edits',()=>{
  const {db,nx}=open();
  nx.observe({neighbors:near(T,tv({name:'auto'}))},T);
  const {id,trust}=find(nx.snapshot(T),'02');
  assert.equal(trust,'unknown');
  const edit={revision:0,name:'  TV da sala ',trust:'known',track:false};
  assert.equal(nx.classify(id,edit,T),200);
  assert.equal(nx.classify(id,edit,T),409);
  assert.equal(nx.classify(999,edit,T),404);
  for(const bad of [null,{...edit,revision:1,trust:'admin'},{...edit,revision:1,name:'a\nb'},{...edit,revision:1,name:'x'.repeat(61)},{...edit,revision:1,track:1}])
    assert.equal(nx.classify(id,bad,T),400);
  nx.observe({neighbors:near(T+60,tv({name:'outro'}))},T+60);
  const again=openInventory(db),late=T+200*86400;
  again.observe({neighbors:near(late)},late);
  const d=find(again.snapshot(late),'02');
  assert.deepEqual([d.name,d.autoName,d.trust,d.revision],['TV da sala','outro','known',1]);
  assert.equal(again.classify(id,{revision:1,name:'',trust:'known',track:false},late),200);
  assert.equal(find(again.snapshot(late),'02').name,'outro');
});
test('Timeline · presence is recorded only when enabled, once per change, and is erased when disabled',()=>{
  const {nx}=open();
  run(nx,T,T+60,()=>[tv()]);
  const {id}=find(nx.snapshot(T+60),'02');
  assert.equal(find(nx.snapshot(T+60),'02').hours,null);
  nx.classify(id,{revision:0,name:'',trust:'trusted',track:true},T+60);
  run(nx,T+120,T+3600,()=>[tv()]);
  run(nx,T+3660,T+9000,()=>[]);
  assert.deepEqual(kindsOf(nx,T+9000),['classificado','ausente']);
  run(nx,T+9060,T+9600,()=>[tv()]);
  assert.deepEqual(kindsOf(nx,T+9600),['classificado','ausente','presente']);
  assert.ok(find(nx.snapshot(T+9600),'02').hours.length>1);
  nx.classify(id,{revision:1,name:'',trust:'trusted',track:false},T+9600);
  assert.deepEqual(kindsOf(nx,T+9600),['classificado']);
});
test('Timeline · a stopped collector never looks like a departure',()=>{
  const {nx}=open();
  nx.observe({neighbors:near(T,tv())},T);
  nx.classify(find(nx.snapshot(T),'02').id,{revision:0,name:'',trust:'known',track:true},T);
  run(nx,T+60,T+600,()=>[tv()]);
  for(let t=T+660;t<T+9000;t+=60)nx.observe({neighbors:null},t);
  run(nx,T+9000,T+9600,()=>[]);
  run(nx,T+9660,T+9900,()=>[tv()]);
  assert.deepEqual(kindsOf(nx,T+9900),['classificado']);
});
test('Timeline · records a new address and a device that arrives after the baseline',()=>{
  const {nx}=open();
  nx.observe({neighbors:near(T,tv())},T);
  nx.observe({neighbors:near(T+900,tv({ips:['192.168.50.77','fe80::2']}),{ref:PHONE,end:'03',ips:[]})},T+900);
  nx.observe({neighbors:near(T+960,tv({ips:['192.168.50.20']}))},T+960);
  assert.deepEqual(kindsOf(nx,T+960),['endereco','novo']);
});
test('Shield · one notice for all new devices, closed by classifying them, uncertain without a collector',()=>{
  const s=openShield(':memory:');
  const phone={ref:PHONE,end:'03',ips:[],confirmed:1,seen:1},time=t=>new Date(t*1000).toISOString();
  const step=(t,...list)=>{
    if(list.length)s.discover({neighbors:near(t,...list)},t);
    s.record({now:t,accessData:null,active:0,blocking:'enabled',measuredAt:time(t),backup:null});
    return s.read().rows.find(r=>r.id==='access.devices');
  };
  try{
    assert.equal(step(T,tv()),undefined);
    const later=T+90000,row=step(later,tv(),phone);
    assert.equal(row.state,'active');
    assert.match(row.title,/1 equipamento novo/);
    assert.equal(step(later+400).state,'uncertain');
    const id=find(s.inventory(later+400),'03').id;
    s.discover({neighbors:near(later+460,phone)},later+460);
    assert.equal(s.classify(id,{revision:0,name:'',trust:'guest',track:false},later+460),200);
    assert.equal(step(later+520,phone).state,'resolved');
    assert.deepEqual(networkFindings(null,T),{findings:[],uncertain:[]});
  }finally{s.close();}
});
test('Map · every node has its own place inside the canvas',()=>{
  const devices=Array.from({length:40},(_,i)=>({id:i,kind:i<30?'fisico':i<38?'tailnet':'sensor',role:i===0?'router':i===1?'servidor':null}));
  const {nodes,links,hidden}=place({devices,services:Array.from({length:20},(_,i)=>({name:'s'+i,up:true}))});
  assert.equal(hidden,0);
  assert.equal(nodes.length,60);
  assert.equal(new Set(nodes.map(n=>n.key)).size,60);
  assert.ok(nodes.every(n=>n.x>=20&&n.x<=canvas.width-20&&n.y>=20&&n.y<=canvas.height-40));
  for(const a of nodes)for(const b of nodes)if(a!==b)assert.ok(Math.hypot(a.x-b.x,a.y-b.y)>=25,a.key+' '+b.key);
  assert.ok(links.every(([a,b])=>nodes.some(n=>n.key===a)&&nodes.some(n=>n.key===b)));
  const names=nodes.filter(n=>n.group==='externo');
  for(const a of names)for(const b of names)if(a!==b)assert.ok(Math.abs(a.x-b.x)>=165||Math.abs(a.y-b.y)>=50,'nomes sobrepostos');
});
test('Map · with a normal number of devices no name covers another',()=>{
  for(let n=1;n<=18;n++){
    const devices=[{id:900,kind:'fisico',role:'router'},{id:901,kind:'fisico',role:'servidor'},{id:902,kind:'sensor'},{id:903,kind:'tailnet'},{id:904,kind:'tailnet'},{id:905,kind:'tailnet'},...Array.from({length:n},(_,i)=>({id:i,kind:'fisico'}))];
    const {nodes}=place({devices,services:[{name:'a',up:true}]}),home=nodes.filter(x=>x.device!==null&&x.device<900);
    for(const a of home)for(const b of nodes)if(a!==b&&!b.side)assert.ok(Math.abs(a.x-b.x)>=120||Math.abs(a.y-b.y)>=44,n+' '+a.key+' '+b.key);
    assert.ok(home.every(x=>x.x>=20&&x.y>=20&&x.y<=canvas.height-40));
  }
});
test('Map · on a phone everything fits the width and hidden devices are counted',()=>{
  const devices=Array.from({length:42},(_,i)=>({id:i,kind:i<32?'fisico':i<40?'tailnet':'sensor',role:i===0?'router':i===1?'servidor':null}));
  const {nodes,links,hidden,size}=place({devices,services:Array.from({length:20},(_,i)=>({name:'s'+i,up:true})),tall:true});
  assert.equal(hidden,6);
  assert.equal(new Set(nodes.map(n=>n.key)).size,nodes.length);
  assert.ok(nodes.every(n=>n.x>=20&&n.x<=size.width-20&&n.y>=20&&n.y<=size.height));
  for(const a of nodes)for(const b of nodes)if(a!==b)assert.ok(Math.hypot(a.x-b.x,a.y-b.y)>=20,a.key+' '+b.key);
  assert.ok(links.every(([a,b])=>nodes.some(n=>n.key===a)&&nodes.some(n=>n.key===b)));
});
test('Inventory · a tailnet peer joined by hand is shown once, without proving it is at home',()=>{
  const {nx}=open();
  const see=t=>nx.observe({neighbors:near(t,...(t===T?[tv()]:[])),tail:{at:t,peers:[{ref:OTHER,host:'pc',online:true}]}},t);
  see(T);
  const at=t=>nx.snapshot(t),pc=at(T).devices.find(d=>d.kind==='tailnet'),host=find(at(T),'02');
  const edit={revision:0,name:'',trust:'trusted',track:false,same:host.id};
  assert.equal(nx.classify(host.id,{...edit,same:pc.id},T),400);
  assert.equal(nx.classify(pc.id,{...edit,same:pc.id},T),400);
  assert.equal(nx.classify(pc.id,{...edit,same:999},T),400);
  assert.equal(nx.classify(pc.id,edit,T),200);
  see(T+7200);
  const one=at(T+7200);
  assert.equal(one.devices.some(d=>d.kind==='tailnet'),false);
  assert.deepEqual([find(one,'02').state,find(one,'02').also[0].state],['antiga','confirmada']);
  assert.equal(place({devices:one.devices}).links.filter(l=>l[2]==='logica').length,1);
  const {same:_,...rest}=edit;
  assert.equal(nx.classify(pc.id,{...rest,revision:1},T+7200),200);
  assert.equal(find(at(T+7200),'02').also.length,1);
  assert.equal(nx.classify(pc.id,{...edit,revision:2,same:null},T+7200),200);
  assert.equal(at(T+7200).devices.some(d=>d.kind==='tailnet'),true);
});
test('Shield · a device marked as important is reported once missing, never because the collector stopped',()=>{
  const {nx}=open();
  run(nx,T,T+2400,()=>[tv()]);
  const {id}=find(nx.snapshot(T+2400),'02'),ids=t=>networkFindings(nx.snapshot(t),t).findings.map(f=>f.id);
  run(nx,T+2460,T+7200,()=>[]);
  assert.deepEqual(ids(T+7200),[]);
  assert.equal(nx.classify(id,{revision:0,name:'',trust:'known',track:false,alert:true},T+7200),200);
  assert.deepEqual(ids(T+7200),['access.lost.'+id]);
  assert.deepEqual(ids(T+7200+1200),['access.collector']);
  assert.deepEqual(networkFindings(nx.snapshot(T+8400),T+8400).uncertain,['access.devices','access.lost.']);
  for(let t=T+7260;t<T+8400;t+=60)nx.observe({neighbors:null},t);
  nx.observe({neighbors:near(T+8400)},T+8400);
  assert.deepEqual(networkFindings(nx.snapshot(T+8400),T+8400),{findings:[],uncertain:['access.lost.']});
  nx.observe({neighbors:null,removed:true},T+8460);
  assert.deepEqual(ids(T+99999),[]);
});
test('Analytics · counts exclude the router and server, name nobody and expire',()=>{
  const {db,nx}=open();
  const router={ref:OTHER,end:'01',ips:['192.168.50.1'],confirmed:1,seen:1,gateway:true};
  run(nx,T,T+300,()=>[tv(),router]);
  const [c]=nx.snapshot(T+300).counts;
  assert.deepEqual([c.total/c.samples,c.peak,c.router===c.samples],[1,1,true]);
  assert.deepEqual(db.prepare('PRAGMA table_info(nx_count)').all().map(x=>x.name),['hour','samples','total','peak','router']);
  nx.observe({neighbors:near(T+36*86400,tv())},T+36*86400);
  assert.equal(nx.snapshot(T+36*86400).counts.length,1);
  const counts=[{hour:480000,samples:2,total:4,peak:3,router:2},{hour:480000+168,samples:2,total:8,peak:5,router:2}];
  assert.deepEqual(week(counts).flat().filter(v=>v!==null),[3]);
  assert.deepEqual(days(counts).map(d=>[d.mean,d.peak,d.hours]),[[2,3,1],[4,5,1]]);
  const many=vendorTotals(Array.from({length:12},(_,i)=>({vendor:'v'+i})));
  assert.deepEqual([many.length,many.at(-1)],[8,['Outros',5]]);
});
test('Map · service names fit and drop the Compose noise',()=>{
  assert.deepEqual(['pihole-pihole-1','cherie-gateway-gateway-1','nextcloud-db-1','aegis-release-20261229-x','site'].map(serviceName),
    ['pihole','cherie-gateway','nextcloud-db','aegis-dashboard','site']);
  assert.equal(serviceName('x'.repeat(40)).length,26);
});
test('Devices · type is a guess from the name first, then the maker',()=>{
  const g=o=>guessType({kind:'fisico',role:null,name:null,autoName:null,vendor:null,...o});
  assert.deepEqual([g({name:'TV da sala',vendor:'Samsung'}),g({autoName:'Galaxy-S21'}),g({name:'PS5'}),g({vendor:'Espressif Inc.'}),g({autoName:'DESKTOP-AB12'}),g({role:'router'}),g({name:'Pixel de Ana'})],
    ['tv','telemovel','consola','casa','computador','rede','telemovel']);
  assert.equal(g({name:'Coisa',vendor:'Acme'}),null);
  assert.equal(g({name:'Atividade'}),null);
});
test('Devices · duplicates need the same name, a random address and no overlap',()=>{
  const d=(id,o)=>({id,kind:'fisico',role:null,name:'Galaxy-S21',autoName:'Galaxy-S21',private:true,state:'antiga',first:id,...o});
  const one=duplicates([d(1),d(2,{state:'confirmada'})]);
  assert.deepEqual([one[0].from,one[0].to],[2,1]);
  assert.equal(duplicates([d(1,{state:'confirmada'}),d(2,{state:'confirmada'})]).length,0);
  assert.equal(duplicates([d(1,{private:false}),d(2,{private:false})]).length,0);
  assert.equal(duplicates([d(1,{autoName:'iPhone',name:'iPhone'}),d(2,{autoName:'iPhone',name:'iPhone'})]).length,0);
  assert.deepEqual(duplicates([d(1,{autoName:'pc-rafa.home'}),{id:9,kind:'tailnet',name:'PC-Rafa · AB12'}]).map(x=>[x.from,x.to]),[[9,1]]);
});
test('Inventory · two addresses of one phone become one device and stop counting as new',()=>{
  const {nx}=open(),late=T+90000;
  const phone=o=>({ref:PHONE,end:'03',private:true,name:'Galaxy-S21',ips:['192.168.50.30'],confirmed:1,seen:1,...o});
  nx.observe({neighbors:near(T,phone())},T);
  nx.observe({neighbors:near(late,phone({ref:OTHER,end:'04',ips:['192.168.50.31']}))},late);
  let view=nx.snapshot(late);
  const [a,b]=[find(view,'03'),find(view,'04')];
  assert.deepEqual(view.duplicates.map(x=>[x.from,x.to]),[[b.id,a.id]]);
  assert.equal(b.isNew,true);
  const edit={revision:0,name:'',trust:'known',track:false,same:a.id};
  assert.equal(nx.classify(b.id,edit,late),200);
  view=nx.snapshot(late);
  assert.equal(view.devices.filter(d=>d.kind==='fisico').length,2);
  const joined=find(view,'03');
  assert.deepEqual([joined.state,joined.isNew,joined.also.length,joined.ips.includes('192.168.50.31')],['confirmada',false,1,true]);
  assert.equal(view.duplicates.length,0);
  // Um só nível, sem ciclos, e o servidor nunca se junta a nada.
  assert.equal(nx.classify(a.id,{revision:0,name:'',trust:'known',track:false,same:b.id},late),400);
  assert.equal(nx.classify(a.id,{revision:0,name:'',trust:'known',track:false,same:a.id},late),400);
  assert.equal(nx.classify(view.devices.find(d=>d.role==='servidor').id,{revision:0,name:'',trust:'known',track:false,same:a.id},late),400);
  assert.equal(nx.classify(b.id,{...edit,revision:1,same:null},late),200);
  assert.equal(nx.snapshot(late).devices.filter(d=>d.kind==='fisico').length,3);
});
test('Inventory · a chosen type is kept, validated and can return to the guess',()=>{
  const {nx}=open();
  nx.observe({neighbors:near(T,tv({name:'Sala-TV'}))},T);
  const {id,guess,type}=find(nx.snapshot(T),'02'),edit={revision:0,name:'',trust:'known',track:false};
  assert.deepEqual([guess,type],['tv',null]);
  assert.equal(nx.classify(id,{...edit,type:'foguetao'},T),400);
  assert.equal(nx.classify(id,{...edit,type:'__proto__'},T),400);
  assert.equal(nx.classify(id,{...edit,type:'consola'},T),200);
  assert.equal(nx.classify(id,{...edit,revision:1},T),200);
  assert.equal(find(nx.snapshot(T),'02').type,'consola');
  assert.equal(nx.classify(id,{...edit,revision:2,type:null},T),200);
  assert.equal(find(nx.snapshot(T),'02').type,null);
});
test('Inventory · hours last five weeks only where tracking is on',()=>{
  const {db,nx}=open();
  nx.observe({neighbors:near(T,tv(),{ref:PHONE,end:'03',ips:[],confirmed:1,seen:1})},T);
  const a=find(nx.snapshot(T),'02').id,b=find(nx.snapshot(T),'03').id;
  assert.equal(nx.classify(a,{revision:0,name:'',trust:'known',track:true},T),200);
  const add=db.prepare('INSERT INTO nx_hour VALUES (?,?,60,60,0)');
  for(const id of [a,b])for(const age of [10,40])add.run(Math.floor(T/3600)-age*24,id);
  nx.observe({neighbors:near(T+60,tv())},T+60);
  const old=id=>db.prepare('SELECT count(*) AS n FROM nx_hour WHERE device=? AND hour<?').get(id,Math.floor(T/3600)-48).n;
  assert.deepEqual([old(a),old(b)],[1,0]);
  assert.equal(find(nx.snapshot(T+60),'03').routine,null);
  assert.ok(find(nx.snapshot(T+60),'02').routine);
});
test('Devices · an unusual hour needs two weeks of that hour',()=>{
  const base=Math.floor(T/3600),make=(n,share)=>Array.from({length:n*24},(_,i)=>[base-n*24+i,share(localHour(base-n*24+i).hour)]);
  const here=localHour(base).hour,off=h=>h===here?0:1,on=()=>1;
  assert.match(routine(make(20,off),T,true).unusual,/quase nunca/);
  assert.match(routine(make(20,on),T,false).unusual,/Costuma/);
  assert.equal(routine(make(10,off),T,true).unusual,null);
  assert.equal(routine(make(20,on),T,true).unusual,null);
  assert.equal(routine(make(20,off),T,null).unusual,null);
  assert.equal(routine([],T,true),null);
  assert.equal(routine(make(20,on),T,true).week.length,7);
});
test('Devices · confidence explains itself',()=>{
  const d=o=>({kind:'fisico',role:null,name:null,vendor:null,private:false,also:[],seen:T,samples:600,revision:0,trust:'unknown',...o});
  assert.equal(confidence(d({name:'TV',vendor:'LG',revision:1,trust:'known'})).level,'alta');
  assert.equal(confidence(d({name:'TV'})).level,'media');
  const low=confidence(d({private:true}));
  assert.deepEqual([low.level,low.no.length],['baixa',2]);
});
test('Inventory · the router list says which devices were not seen',()=>{
  const {nx}=open();
  nx.observe({neighbors:near(T,tv()),router:readRouter({at:T,devices:[{ref:TV,name:'TV'},{ref:PHONE,name:'Telemóvel'}]},T)},T);
  const {coverage,devices}=nx.snapshot(T);
  assert.deepEqual(coverage.missing.map(m=>[m.name,m.seen]),[['Telemóvel',null]]);
  assert.deepEqual(devices.find(d=>d.name==='TV').from,['router','vizinhos']);
});
