// V15 · Períodos, padrões por hora e dia, e disponibilidade. Funções puras sobre médias por hora.
import {localHour} from './devices.mjs';
import {SITES as HOSTS} from './site.mjs';
const DAY=86400,HOUR=3600;
export const METRICS=[['cpu','CPU','%'],['ram','Memória usada','GiB'],['disk','Disco livre','GiB'],['temperature','Temperatura do CPU','°C']];
const mean=v=>v.length?v.reduce((a,b)=>a+b,0)/v.length:null;
const values=(rows,k)=>rows.map(r=>r[k]).filter(Number.isFinite);

// Quanto do período foi mesmo medido. Uma média sobre metade das horas não descreve o período.
export const trust=(n,expected)=>!expected||n/expected<0.25?'insuficiente':n/expected<0.7?'parcial':'boa';
export function compare(hours,now,days){
  const end=Math.floor(now/HOUR),size=days*24;
  const part=(a,b)=>hours.filter(r=>r.hour>=a&&r.hour<b),current=part(end-size,end),before=part(end-2*size,end-size);
  return {days,hours:current.length,trust:trust(current.length,size),before:trust(before.length,size),
    metrics:METRICS.map(([id,name,unit])=>{
      const a=values(current,id),b=values(before,id),now=trust(a.length,size)==='insuficiente'?null:mean(a),old=trust(b.length,size)==='insuficiente'?null:mean(b);
      return {id,name,unit,now,old,max:a.length?a.reduce((m,x)=>Math.max(m,x),-Infinity):null,change:now===null||old===null?null:now-old};
    })};
}
// Um valor por hora do dia e por dia da semana. Precisa de várias semanas para o dia da semana dizer alguma coisa.
export function profile(hours,id){
  const cells=Array.from({length:7},()=>Array.from({length:24},()=>[]));
  for(const r of hours)if(Number.isFinite(r[id])){
    const l=localHour(r.hour);
    cells[(new Date(l.day+'T12:00:00Z').getUTCDay()+6)%7][l.hour].push(r[id]);
  }
  const weeks=Math.min(...cells.map(d=>Math.max(...d.map(c=>c.length))));
  return {cells:cells.map(d=>d.map(mean)),byHour:Array.from({length:24},(_,h)=>mean(cells.flatMap(d=>d[h]))),weeks,ready:weeks>=2};
}
// Descida de espaço livre num dia, comparada com o ritmo habitual das semanas anteriores.
export function growth(hours,now){
  const end=Math.floor(now/HOUR),free=h=>{const v=values(hours.filter(r=>r.hour>h-3&&r.hour<=h),'disk');return mean(v);};
  const drops=[];
  for(let d=1;d<=14;d++){const a=free(end-(d+1)*24),b=free(end-d*24);if(a!==null&&b!==null)drops.push(a-b);}
  const a=free(end-24),b=free(end);
  if(a===null||b===null||drops.length<5)return {state:'insufficient',days:drops.length};
  const sorted=[...drops].sort((x,y)=>x-y),usual=sorted[sorted.length>>1],today=a-b;
  // Um backup ou uma imagem nova ocupam alguns GiB: só conta acima de 5 GiB e bem fora do habitual.
  return {state:today>=5&&today>=4*Math.max(usual,0.25)?'unusual':'normal',today,usual,days:drops.length};
}
const SITES=[...HOSTS.map((h,i)=>['edge.http'+i,h]),['dns.disabled','Filtragem do Pi-hole']];
// Tempo sem incidente aberto. Mede o que o Shield viu, não o que cada visitante sentiu.
export function availability(episodes,from,to,since){
  const start=Math.max(from,since??from),total=to-start;
  if(total<DAY)return [];
  return SITES.map(([rule,name])=>{
    const spans=episodes.filter(e=>e.id===rule&&e.first<to&&(e.resolved??to)>start).map(e=>[Math.max(e.first,start),Math.min(e.resolved??to,to)]).sort((a,b)=>a[0]-b[0]);
    let down=0,last=start;
    for(const [a,b] of spans){down+=Math.max(0,b-Math.max(a,last));last=Math.max(last,b);}
    return {rule,name,share:1-down/total,minutes:Math.round(down/60),times:spans.length};
  });
}
export function csv(hours){
  const n=v=>Number.isFinite(v)?String(Math.round(v*1000)/1000).replace('.',','):'';
  return '\ufeffinicio_utc;cpu_pct;ram_gib;disco_livre_gib;temperatura_cpu_c;leituras\r\n'+hours.map(r=>[new Date(r.hour*3600000).toISOString(),n(r.cpu),n(r.ram),n(r.disk),n(r.temperature),r.n].join(';')).join('\r\n')+'\r\n';
}
export function periods({hours,episodes,since,now}){
  return {at:now,first:hours[0]?.hour??null,compare:[7,30,90].map(d=>compare(hours,now,d)),profile:profile(hours,'cpu'),growth:growth(hours,now),
    availability:[7,30,90].map(d=>({days:d,known:since?Math.min(d,Math.floor((now-since)/DAY)):0,services:availability(episodes??[],now-d*DAY,now,since)}))};
}
