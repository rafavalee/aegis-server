import test from 'node:test';
import assert from 'node:assert/strict';
import {readPosture} from './dashboard/posture.mjs';
import {entries,find} from './dashboard/search.mjs';
import {allows} from './dashboard/accounts.mjs';

const now=1_800_000_000;
const report=(extra={})=>({schema:1,at:now-60,checks:[{id:'ufw',area:'Firewall',level:'ok',text:'UFW ativo',how:null}],networks:[{name:'web',containers:['site']}],
  containers:[{name:'site',writable:1,readonly:true,locked:true,pinned:false,caps:['NET_ADMIN']}],secrets:[{name:'Telegram',days:9}],...extra});

test('Posture · a valid report passes and an old one is marked',()=>{
  const v=readPosture(report(),now);
  assert.equal(v.stale,false);
  assert.deepEqual([v.checks.length,v.networks[0].containers,v.containers[0].writable,v.secrets[0].days],[1,['site'],1,9]);
  assert.equal(readPosture(report({at:now-7201}),now).stale,true);
});
test('Posture · broken input is refused and unknown fields never reach the browser',()=>{
  for(const bad of [null,{},report({schema:2}),report({at:now+3600}),report({checks:[]}),report({checks:'x'})])assert.throws(()=>readPosture(bad,now));
  const v=readPosture(report({private:'/etc/x',checks:[{id:'a',area:'b',level:'ok',text:'c',path:'/etc/x'},{id:'a',area:'b',level:'outro',text:'c'}],
    containers:[{name:'site',Source:'/etc/x',caps:'x'}],networks:null,secrets:[{name:'a',days:-1,value:'x'}]}),now);
  assert.equal(v.checks.length,1);
  assert.doesNotMatch(JSON.stringify(v),/etc/);
  assert.deepEqual([v.networks,v.secrets,v.containers[0].writable],[[],[],null]);
});
test('Posture · belongs to the Shield area for viewer accounts',()=>{
  assert.equal(allows({name:'a',areas:['pihole']},'GET','/api/shield/servidor'),true);
  assert.equal(allows({name:'a',areas:['core']},'GET','/api/shield/servidor'),false);
});
test('Search · finds devices, containers, incidents and reports without accents or order',()=>{
  const list=entries({inventory:{devices:[{id:1,name:'Televisão da sala',vendor:'LG',ips:['192.0.2.7','fe80::1'],also:[{id:2,name:'tv-tailnet',ips:[]}]},{id:3,name:null,vendor:'Espressif',ips:[]}]},
    shield:{docker:{current:{items:[{name:'nextcloud-app-1'}]}},rows:[{uid:'63b315c9-46d3',title:'Filtragem DNS desativada',state:'resolved'}]},reports:[{kind:'diario',day:'2026-12-30'}]});
  const names=q=>find(list,q).map(e=>e.name);
  assert.deepEqual(names('televisao'),['Televisão da sala']);
  assert.deepEqual(names('sala LG'),['Televisão da sala']);
  assert.deepEqual(names('192.0.2.7'),['Televisão da sala']);
  assert.deepEqual(names('tv-tail'),['tv-tailnet']);
  assert.deepEqual(names('espressif'),['Espressif']);
  assert.equal(find(list,'nextcloud')[0].view,'pihole');
  assert.equal(find(list,'inc-63b3')[0].detail,'INC-63B315C9 · encerrado');
  assert.equal(find(list,'2026-12-30')[0].view,'intel');
  for(const q of ['','a',' ','fe80','nada disto'])assert.deepEqual(names(q),[],q);
});
test('Search · missing sources give fewer results, never an error',()=>{
  assert.deepEqual(entries({inventory:null,shield:null,reports:null}),[]);
  const many=entries({shield:{docker:{current:{items:Array.from({length:40},(_,i)=>({name:'app-'+i}))}}}});
  assert.equal(find(many,'app').length,12);
});
