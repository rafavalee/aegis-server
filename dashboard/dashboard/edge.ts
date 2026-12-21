import {hosts} from './perimeter.ts';
import type {Finding} from './shield.ts';
type Stats={n:number;ok:number;mean:number|null;p50:number|null;p95:number|null};
type Counts={codes?:Record<string,number>;requests:number;bytes:number;e4:number;e5:number};
export type Edge={
 daily?:{date:string;services:(Stats&{host:string;http:Counts|null})[];security:unknown};
 geo?:(Record<string,number>|null)[];telegram?:'off'|'on'|'error';at:number;end:number;
 probes:{stats?:Stats;previous?:Stats;timeline?:[number,number|null,number|null][];code?:number;ms?:number;expected:number;failures:number;series:(number|null)[]}[];
 traffic:{previous?:Counts|null;day?:Counts;recent?:Counts;baseline:number|null;spike:boolean|null;trend:{at:number;value:number}[];error?:string}[];
 waf:{previous?:number|null;total?:number;actions?:Record<string,number>;error?:string}[]};
export function evaluateEdge(r:Edge|null,now:number,last=0){
  const findings:Finding[]=[];
  const uncertain:string[]=[];
  const add=(id:string,title:string,action:string,level:Finding['level']='review')=>findings.push({id:'edge.'+id,title,action,level});
  const nat=(v:unknown)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
  const valid=(c:Counts|undefined)=>c&&[c.requests,c.bytes,c.e4,c.e5].every(nat);
  if(!r||!Number.isSafeInteger(r.at)||now-r.at>720||r.at>now+5||r.at<last||
    ![r.probes,r.traffic,r.waf].every((v,i)=>Array.isArray(v)&&v.length===(i===2?2:3)&&v.every(x=>x&&typeof x==='object'))||
    !nat(r.end)||r.end>r.at||r.at-r.end>600||
    r.probes.some((p,i)=>!Array.isArray(p.series)||!nat(p.failures)||p.expected!==(i===1?404:200))||
    r.traffic.some(m=>!m.error&&(!valid(m.day)||!valid(m.recent)||!Array.isArray(m.trend)||m.trend.some(t=>!t||!nat(t.at)||!nat(t.value))))||
    r.waf.some(w=>!w.error&&(!nat(w.total)||!w.actions||!Object.values(w.actions).every(nat)))){
    add('unknown','Recolha HTTP indisponível','Verifica o temporizador aegis-edge.','unknown');
    return {stamp:0,report:null,findings,uncertain};
  }
  hosts.forEach((h,i)=>{
    const p=r.probes[i],m=r.traffic[i];
    if(p.code!==p.expected){
      if(p.failures>=2)add('http'+i,h+' · Resposta inesperada','Confirma a ligação do ASUS, o túnel e a aplicação.','urgent');
      else uncertain.push('edge.http'+i);
    }
    if(!m.recent)uncertain.push('edge.errors'+i);
    else if(m.recent.e5>=5 && m.recent.e5>=m.recent.requests*0.1)add('errors'+i,h+' · Respostas 5xx','Verifica os registos dos últimos 15 minutos.');
    if(m.spike===true)add('peak'+i,h+' · Pico de pedidos','Compara os pedidos com a mediana das janelas anteriores.');
    else if(m.spike!==false)uncertain.push('edge.peak'+i);
  });
  if(r.traffic.some(m=>!m.day)||r.waf.some(w=>w.total===undefined))add('partial','Analytics incompleto','Confirma as permissões e os dados disponíveis em Perimeter.','unknown');
  return {stamp:r.at,report:r,findings,uncertain};
}

export function commonCause(d:Edge,cloud?:import('./perimeter.ts').Report){
  const failed=hosts.filter((_,i)=>d.probes[i].failures>=2);
  if(failed.length<2)return '';
  const fallback='Há falhas simultâneas. Verifica a ligação do servidor e as origens.';
  if(!cloud||Math.abs(cloud.at-d.at)>360)return fallback;
  const routes=failed.map(h=>cloud.routes[h]);
  if(routes.some(r=>r.length!==1)||new Set(routes.map(r=>r[0].ref)).size!==1)return fallback;
  return routes.every(r=>['down','inactive','degraded'].includes(r[0].status))
    ?'Possível falha comum no túnel. Confirma o conector antes de intervir nas aplicações.'
    :'Os serviços afetados partilham um túnel. A causa continua por confirmar.';
}
