import type {Finding} from './shield.ts';
export const hosts=['rafaelvale.dev','share.rafaelvale.dev','cheriejewelrystore.com'];
type Tunnel={ref:string;status:'healthy'|'down'|'degraded'|'inactive'};
export type Report={at:number;local:number;routes:Record<string,Tunnel[]>};
export function perimeter(raw:Report|null,now:number,last=0){
  const unknown=():{report:null;stamp:number;findings:Finding[]}=>({report:null,stamp:0,findings:[
    {id:'cf.unknown',level:'unknown',title:'Rotas Cloudflare por confirmar',action:'Verifica as rotas exatas e o coletor Perimeter.'}]});
  if(!raw||!Number.isSafeInteger(raw.at)||raw.at<last||raw.at>now+5||now-raw.at>720||
    !Number.isSafeInteger(raw.local)||raw.local<0)return unknown();
  const report:Report={at:raw.at,local:raw.local,routes:{}};
  const findings:Finding[]=[];
  const seen=new Set<string>();
  for(const h of hosts){
    const routes=raw.routes?.[h];
    if(!Array.isArray(routes)||routes.length>50)return unknown();
    report.routes[h]=[];
    for(const t of routes){
      if(typeof t?.ref!=='string'||!/^[a-f0-9]{12}$/.test(t.ref)||!['healthy','down','degraded','inactive'].includes(t.status))return unknown();
      report.routes[h].push({ref:t.ref,status:t.status});
      if(t.status!=='healthy'&&!seen.has(t.ref)){
        findings.push({id:'cf.tunnel.'+t.ref,level:t.status==='down'?'urgent':'review',
          title:'Túnel '+t.ref+' · '+t.status,action:'Verifica o conector e as rotas em Perimeter.'});
        seen.add(t.ref);
      }
    }
  }
  if(hosts.some(h=>report.routes[h].length!==1))findings.push(...unknown().findings);
  return {report,stamp:raw.at,findings};
}
