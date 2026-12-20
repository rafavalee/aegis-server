import {hosts} from './perimeter.ts';
import type {Finding} from './shield.ts';
type Counts={requests:number;bytes:number;e4:number;e5:number};
export type Edge={at:number;end:number;
 probes:{code?:number;ms?:number;expected:number;failures:number;series:(number|null)[]}[];
 traffic:{day?:Counts;recent?:Counts;baseline:number|null;spike:boolean|null;trend:{at:number;value:number}[];error?:string}[];
 waf:{total?:number;actions?:Record<string,number>;error?:string}[]};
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
