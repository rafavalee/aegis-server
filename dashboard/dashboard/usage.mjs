// V18 · Quanto custa o próprio dashboard: tempo por módulo, memória e tamanho das bases. Vive em memória e recomeça a cada arranque.
import {statSync} from 'node:fs';
import {performance} from 'node:perf_hooks';
export function meter(){
  const areas=new Map(),since=Date.now();
  return {
    middleware(request,response,next){
      const name=/^\/api\/([a-z-]{1,30})(?=\/|$)/.exec(request.originalUrl.split('?')[0])?.[1],start=performance.now();
      if(name)response.once('finish',()=>{
        // Uma rota inventada não pode encher a memória.
        if(response.statusCode===404||!areas.has(name)&&areas.size>=40)return;
        const a=areas.get(name)??{count:0,total:0,max:0,failed:0},ms=performance.now()-start;
        a.count++;a.total+=ms;a.max=Math.max(a.max,ms);if(response.statusCode>=500)a.failed++;
        areas.set(name,a);
      });
      next();
    },
    read(files){
      const size=f=>{try{return statSync(f).size;}catch{return 0;}};
      return {since,memory:process.memoryUsage().rss,cpu:process.cpuUsage().user/1e6+process.cpuUsage().system/1e6,
        databases:files.filter(Boolean).map(f=>({name:f.split('/').at(-1),bytes:size(f)+size(f+'-wal')})),
        areas:[...areas].map(([name,a])=>({name,count:a.count,mean:a.total/a.count,max:a.max,failed:a.failed})).sort((a,b)=>b.mean*b.count-a.mean*a.count)};
    },
  };
}
