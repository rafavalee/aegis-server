// Carga controlada contra a demonstração. Nunca aponta para um servidor verdadeiro. Uso: node demo/load.mjs [segundos] [clientes]
import {execFileSync} from 'node:child_process';
import {PASSWORD} from './data.mjs';
import {ORIGIN,start} from './start.mjs';
const seconds=Number(process.argv[2]??20),clients=Number(process.argv[3]??10),demo=await start({proxy:false});
try{
  const r=await fetch(demo.url+'/login',{method:'POST',redirect:'manual',headers:{origin:ORIGIN,'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({password:PASSWORD})});
  const cookie=r.headers.get('set-cookie').split(';')[0],times=new Map(),paths=['/api/shield/incidents','/api/nexus/inventario','/api/servidor/historico?range=7d','/api/intelligence','/api/intelligence/periodos','/api/avisos','/api/shield/servidor'];
  let failed=0;
  const until=Date.now()+seconds*1000;
  await Promise.all(Array.from({length:clients},async(_,c)=>{
    for(let i=c;Date.now()<until;i++){
      const path=paths[i%paths.length],t=performance.now(),q=await fetch(demo.url+path,{headers:{cookie}});
      await q.arrayBuffer();if(q.status!==200)failed++;
      if(!times.has(path))times.set(path,[]);times.get(path).push(performance.now()-t);
    }
  }));
  const at=(v,q)=>[...v].sort((a,b)=>a-b)[Math.min(v.length-1,Math.floor(v.length*q))].toFixed(0);
  const total=[...times.values()].reduce((n,v)=>n+v.length,0);
  console.log(`${clients} clientes, ${seconds} s: ${total} pedidos, ${(total/seconds).toFixed(0)} por segundo, ${failed} falhas`);
  for(const [p,v] of times)console.log(`${p} · mediana ${at(v,.5)} ms · 95 % em ${at(v,.95)} ms`);
  try{const pid=execFileSync('pgrep',['-f','dashboard/server.mjs'],{encoding:'utf8'}).split('\n')[0];console.log('Memória do dashboard: '+Math.round(Number(execFileSync('ps',['-o','rss=','-p',pid],{encoding:'utf8'}))/1024)+' MiB');}catch{}
}finally{demo.stop();}
