import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {nexus} from './dashboard/nexus.mjs';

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
