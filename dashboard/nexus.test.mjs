import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {nexus} from './dashboard/nexus.mjs';
import {lanDevices} from './dashboard/lan.mjs';

const peer=(ref,online,first)=>({ref,online,first,host:'h-'+ref});
const open=()=>nexus(new DatabaseSync(':memory:'));

test('nexus records transitions, availability and new devices once per collection',()=>{
  const n=open();
  assert.equal(n.snapshot(1000),null);
  assert.equal(n.observe([peer('a',true,1000)],1000),true);
  assert.equal(n.observe([peer('a',true,1000)],1000),false);
  n.observe([peer('a',false,1000),peer('b',true,1060)],1060);
  const view=n.snapshot(1070),[b,a]=view.devices;
  assert.deepEqual(view.changes.map(c=>[c.ref,c.online]),[['a',false]]);
  assert.equal(a.availability,0.5);
  assert.equal(a.samples,2);
  assert.equal(a.isNew,false);
  assert.equal(b.isNew,true);
});

test('nexus does not report a state from a stale or missing collection',()=>{
  const n=open();
  n.observe([peer('a',true,1000),peer('b',true,1000)],1000);
  n.observe([peer('a',true,1000)],1060);
  assert.equal(n.snapshot(1070).devices.find(d=>d.ref==='b').online,null);
  const stale=n.snapshot(1060+181);
  assert.equal(stale.fresh,false);
  assert.ok(stale.devices.every(d=>d.online===null));
});

test('nexus forgets devices unseen for 30 days',()=>{
  const n=open();
  n.observe([peer('a',true,1000)],1000);
  n.observe([peer('b',true,1000)],1000+31*86400);
  assert.deepEqual(n.snapshot(1000+31*86400).devices.map(d=>d.ref),['b']);
});

test('nexus history starts at its own first collection, not at the inherited first sighting',()=>{
  const n=open();
  n.observe([peer('a',true,100)],90000);
  const view=n.snapshot(90010);
  assert.equal(view.since,90000);
  assert.equal(view.devices[0].first,100);
});

test('lan devices hide hardware addresses and mark recent and new ones',()=>{
  const now=200000;
  const device=(id,first,last,ip,extra={})=>({id,hwaddr:'aa:bb:cc:dd:ee:0'+id,firstSeen:first,lastQuery:last,
    numQueries:5,macVendor:'Exemplo',ips:[{ip,name:null}],...extra});
  const list=lanDevices({devices:[device(1,100,now-30,'192.0.2.10'),device(2,now-60,now-900,'192.0.2.11'),
    device(3,100,now,'127.0.0.1'),{id:'x'}]},now);
  assert.deepEqual(list.map(d=>[d.ref,d.active,d.isNew]),[[1,true,false],[2,false,true]]);
  assert.doesNotMatch(JSON.stringify(list),/aa:bb/);
  assert.equal(lanDevices({},now),null);
});

test('lan devices that never queried are not listed',()=>{
  const list=lanDevices({devices:[{id:1,hwaddr:'ip-192.0.2.9',firstSeen:100,lastQuery:0,numQueries:0,ips:[{ip:'192.0.2.9'}]}]},200);
  assert.deepEqual(list,[]);
});

test('Nexus · the server does not list itself as a network device',()=>{
  const body={devices:[{id:1,hwaddr:'aa:bb:cc:dd:ee:ff',firstSeen:100,lastQuery:190,numQueries:1,ips:[{ip:'192.0.2.5'}]}]};
  assert.equal(lanDevices(body,200).length,1);
  assert.equal(lanDevices(body,200,['192.0.2.5']).length,0);
});
