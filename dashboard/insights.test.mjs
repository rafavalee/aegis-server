import test from 'node:test';
import assert from 'node:assert/strict';
import {analyse,digestSummary,deviation,diskForecast,reportText} from './dashboard/insights.mjs';
import {layout} from './dashboard/netmap.mjs';

const series=(n,step,value)=>Array.from({length:n},(_,i)=>({time:1000000-(n-1-i)*step,value:value(i,n)}));

test('a jump in the last hour is an anomaly; flat data and short history are not',()=>{
  assert.equal(deviation(series(100,300,(i,n)=>i>=n-12?90:10),1000000,5).state,'anomaly');
  assert.equal(deviation(series(100,300,()=>10),1000000,5).state,'normal');
  assert.equal(deviation(series(10,300,()=>10),1000000,5).state,'insufficient');
});

test('disk forecast needs a day of data and a real decline',()=>{
  assert.equal(diskForecast(series(20,300,()=>100)),null);
  assert.equal(diskForecast(series(100,3600,()=>100)).daysLeft,null);
  assert.ok(diskForecast(series(100,3600,i=>200-i)).daysLeft<6);
});

test('report states missing sources instead of zeros and groups close incidents',()=>{
  const empty=analyse({now:1000000});
  assert.match(reportText(empty),/Incidentes novos: sem dados/);
  const row=(first,title)=>({id:'x.'+title,first,title,action:'ver',level:'review',state:'active'});
  const full=analyse({now:1000000,rows:[row(999000,'A'),row(999100,'B'),row(500000,'C')]});
  assert.deepEqual(full.diagnoses.map(d=>d.titles),[['A','B'],['C']]);
  assert.equal(full.suggestions.length,3);
});

test('map places every node inside the drawing',()=>{
  const nodes=layout({tail:[{ref:'aaaaaaaaaaaa',online:true}],lan:[{ref:1,ip:'192.0.2.1',active:false}],room:'online',services:[{name:'x',up:true}]});
  assert.equal(nodes.length,4);
  assert.ok(nodes.every(n=>n.x>0&&n.x<900&&n.y>0&&n.y<540));
  const many=layout({services:Array.from({length:20},(_,i)=>({name:'aegis-release-'+i,up:true}))});
  assert.equal(many.length,14);
  assert.ok(many.every((n,i)=>i===0||n.y-many[i-1].y>=30));
});

test('the summary for Telegram carries only identifiers and numbers',()=>{
  const out=digestSummary(analyse({now:1000000,rows:[{first:999000,title:'segredo',action:'x',level:'review',state:'active'}],
    nexus:{devices:[{host:'nome-privado',online:true}]}}));
  assert.deepEqual([out.online,out.devices,out.diskDays],[1,1,null]);
  assert.doesNotMatch(JSON.stringify(out),/segredo|nome-privado/);
});

test('real host history has one point every 30 minutes and is still judged',async()=>{
  const {createHostHistory}=await import('./dashboard/host-history.mjs');
  const history=createHostHistory(':memory:'),now=Date.now();
  for(let t=now-3*86400000;t<=now;t+=60000)
    history.record({measuredAt:new Date(t).toISOString(),cpuPercent:t>now-3600000?90:10,memory:{used:3e9},disk:{free:2e11},temperature:48});
  const r=analyse({host:history.read('7d',now).points,now:Math.floor(now/1000)});
  assert.deepEqual(r.metrics.slice(0,3).map(m=>m.state),['anomaly','normal','normal']);
  history.close();
});

test('the summary counts new LAN devices without naming them',()=>{
  const out=digestSummary(analyse({now:1000000}),[{isNew:true,name:'segredo'},{isNew:false}]);
  assert.equal(out.newLan,1);
  assert.ok(!JSON.stringify(out).includes('segredo'));
  assert.equal(digestSummary(analyse({now:1000000}),null).newLan,null);
});
