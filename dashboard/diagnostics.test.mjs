import test from 'node:test';
import assert from 'node:assert/strict';
import {diagnose} from './dashboard/diagnostics.mjs';

const row=(minuteUTC,total=2,valid=total)=>({minuteUTC,total,valid});

test('diagnostics report gaps, sensor errors and reception',()=>{
  const d=diagnose({ageSeconds:10,latest:{ts:1200,uptime:200,rssi:-75}},[row(600),row(660,2,1),row(1140)],1200);
  assert.deepEqual(d.gaps,[{from:720,to:1140,minutes:7}]);
  assert.equal(d.signal,'Fraco');
  assert.equal(d.bootedAt,1000);
  assert.equal(d.reception,30);
  assert.ok(Math.abs(d.sensorErrors-100/6)<0.01);
});

test('an ongoing outage counts and missing data stays unknown',()=>{
  assert.equal(diagnose(null,[row(0)],600).gaps[0].minutes,9);
  const empty=diagnose(null,[],100);
  assert.deepEqual([empty.reception,empty.sensorErrors,empty.signal],[null,null,null]);
});
