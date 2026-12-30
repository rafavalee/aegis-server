// Estado do servidor publicado por um coletor com privilégios. O dashboard só valida e mostra.
const LEVELS=new Set(['ok','review','unknown']);
const text=(s,max)=>typeof s==='string'&&s.length<=max?s:null;
const name=s=>text(s,100)??'?';
const nat=n=>Number.isSafeInteger(n)&&n>=0;

export function readPosture(v,now){
  if(v?.schema!==1||!nat(v.at)||v.at>now+60||!Array.isArray(v.checks)||!v.checks.length||v.checks.length>100)throw Error('Relatório inválido');
  const rows=(list,max)=>Array.isArray(list)?list.slice(0,max):[];
  return {at:v.at,stale:now-v.at>7200,
    checks:v.checks.flatMap(c=>LEVELS.has(c?.level)&&text(c.text,400)?[{id:name(c.id),area:name(c.area),level:c.level,text:c.text,how:text(c.how,200)}]:[]),
    networks:rows(v.networks,100).map(n=>({name:name(n?.name),containers:rows(n?.containers,100).map(name)})),
    containers:rows(v.containers,200).map(c=>({name:name(c?.name),writable:nat(c?.writable)?c.writable:null,readonly:c?.readonly===true,
      locked:c?.locked===true,pinned:c?.pinned===true,restarts:nat(c?.restarts)?c.restarts:0,version:text(c?.version,40),days:nat(c?.days)?c.days:null,caps:rows(c?.caps,50).map(name)})),
    storage:rows(v.storage,30).flatMap(s=>nat(s?.bytes)&&text(s.name,100)?[{name:s.name,bytes:s.bytes}]:[]),
    disks:rows(v.disks,20).flatMap(d=>typeof d?.name==='string'&&/^[a-z0-9]{2,20}$/.test(d.name)?[{name:d.name,...Object.fromEntries(['hours','wear','bad','temperature'].map(k=>[k,nat(d[k])?d[k]:null]))}]:[]),
    docker:rows(v.docker,10).flatMap(d=>nat(d?.bytes)?[{kind:name(d.kind),bytes:d.bytes,free:nat(d.free)?d.free:null}]:[]),
    hardware:v.hardware&&typeof v.hardware==='object'?{...Object.fromEntries(['model','cpu','system','kernel'].map(k=>[k,text(v.hardware[k],120)])),...Object.fromEntries(['threads','memory'].map(k=>[k,nat(v.hardware[k])?v.hardware[k]:null])),
      drives:rows(v.hardware.drives,20).flatMap(d=>nat(d?.bytes)?[{name:name(d.name),bytes:d.bytes,kind:name(d.kind)}]:[])}:null,
    secrets:rows(v.secrets,50).flatMap(s=>nat(s?.days)?[{name:name(s.name),days:s.days}]:[])};
}
