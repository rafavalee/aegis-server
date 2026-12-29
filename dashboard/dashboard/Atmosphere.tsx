import {useEffect,useState} from 'react';
import './atmosphere.css';
const names={t:'Temperatura',h:'Humidade',lightPct:'Luz relativa'};
type Key=keyof typeof names;
const labels={online:'Online',offline:'Sem sinal',sensor_error:'Falha no DHT11',waiting:'À espera de dados',collector_offline:'MQTT desligado'};
type Row={minuteUTC:number,t:number|null,h:number|null,lightPct:number,valid:number,total:number};
type Data={now:number,interval:number,rows:Row[],status:{state:keyof typeof labels,ageSeconds:number|null,latest:null|{t:number|null,h:number|null,adc:number,ts:number,rssi:number,uptime:number}}};
const fmt=(x:number|null|undefined,u='')=>x==null?'—':x.toLocaleString('pt-PT',{maximumFractionDigits:1})+u;
const stamp=(x:number)=>new Date(x*1000).toLocaleString('pt-PT',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',timeZone:'Europe/Lisbon'});
const duration=(s:number)=>s<60?s+' s':s<3600?Math.floor(s/60)+' min':Math.floor(s/3600)+' h '+Math.floor(s%3600/60)+' min';
function Trend({data,k}:{data:Data,k:Key}){
 const [idx,select]=useState<number|null>(null);
 const {rows,interval,now}=data;
 const series=rows.filter(r=>r[k]!=null);
 if(!series.length)return <p>Sem leituras válidas neste período.</p>;
 const values=series.map(r=>r[k]!);
 const lo=Math.min(...values),hi=Math.max(...values);
 const u=k==='t'?' °C':' %';
 const count=(r:Row)=>k==='lightPct'?r.total:r.valid;
 const n=series.reduce((a,r)=>a+count(r),0);
 const avg=series.reduce((a,r)=>a+r[k]!*count(r),0)/n;
 const span=interval===60?86400:interval===900?604800:7776000;
 const start=Math.max(now-span-interval,series[0].minuteUTC);
 const end=Math.max(start+interval,series[series.length-1].minuteUTC);
 const x=(r:Row)=>4+792*(r.minuteUTC-start)/(end-start);
 const y=(r:Row)=>90-70*(r[k]!-(lo+hi)/2)/Math.max(.5,(hi-lo)/2);
 const i=Math.min(idx??series.length-1,series.length-1),point=series[i];
 return <div className="at-chart">
 <div className="at-line"><strong>{names[k]}</strong><small>{n} leituras · médias de {interval===60?'1 min':interval===900?'15 min':'1 dia UTC'}</small></div>
 <svg role="img" aria-label={names[k]+' ao longo do tempo'} viewBox="0 0 800 180" preserveAspectRatio="none" onPointerMove={e=>{
 const rect=e.currentTarget.getBoundingClientRect(),pos=(e.clientX-rect.left)*800/rect.width;
 select(series.reduce((a,r,b)=>Math.abs(x(r)-pos)<Math.abs(x(series[a])-pos)?b:a,0));
 }} onPointerLeave={()=>select(null)}>
 {[20,90,160].map(v=><path key={v} stroke="var(--rule)" d={'M0 '+v+'H800'}/>)}
 <path d={series.map((r,j)=>(j&&r.minuteUTC-series[j-1].minuteUTC===interval?'L':'M')+x(r)+' '+y(r)).join(' ')} fill="none" stroke="var(--accent)" strokeWidth="2" vectorEffect="non-scaling-stroke"/>
 {series.map((r,j)=> <circle key={r.minuteUTC} cx={x(r)} cy={y(r)} r={j===i?4:series.length<100?2.3:1.2} fill={j===i?'var(--green)':'var(--accent)'}/>)}
 <path d={'M'+x(point)+' 0v180'} stroke="var(--green)" strokeDasharray="3 4"/>
 </svg>
 <div className="at-line"><small>{stamp(series[0].minuteUTC)}</small><small>{stamp(series[series.length-1].minuteUTC)}</small></div>
 <input aria-label="Explorar intervalos" type="range" min="0" max={series.length-1} value={i} onChange={e=>select(+e.target.value)}/>
 <div className="at-line"><span>{stamp(point.minuteUTC)} · <b>{fmt(point[k],u)}</b></span><small>{count(point)} amostras</small></div>
 <p>Mín. {fmt(lo,u)} · Média {fmt(avg,u)} · Máx. {fmt(hi,u)}</p>
 <small>Extremos das médias por intervalo. Horas de Lisboa. As falhas interrompem a linha.</small>
 </div>;
}
export default function Atmosphere(){
 const [period,choose]=useState('24h'),[metric,set]=useState<Key>('t');
 const [data,save]=useState<Data|null>(null),[error,fail]=useState(false);
 useEffect(()=>{
 let disposed=false,id=0;
 const c=new AbortController();
 async function load(){
 try{
 const r=await fetch('/api/atmosphere/'+period,{signal:c.signal,cache:'no-store'});
 if(!r.ok)throw Error();
 const v=await r.json();
 if(!disposed){save(v);fail(false)}
 }catch{if(!disposed){save(null);fail(true)}}
 if(!disposed)id=window.setTimeout(load,30000);
 }
 load();return ()=>{disposed=true;c.abort();clearTimeout(id)};
 },[period]);
 const s=data?.status,a=s?.latest;
 const fresh=s?.state==='online',t=fresh?a?.t:null,h=fresh?a?.h:null;
 const alpha=t!=null&&h?Math.log(h/100)+17.62*t/(243.12+t):null;
 const comfort=t==null||h==null?'Sem avaliação':t<18||t>26||h<35||h>65?'Fora da faixa':'Dentro da faixa';
 return <section className="at-room">
 <div className="at-line"><div><small>QUARTO / ESP32</small><h1>Atmosphere</h1></div>
 <strong role="status" className={fresh?'at-ok':''}>{error?'Coletor indisponível':s?labels[s.state]:'A atualizar…'}</strong></div>
 {error&&<p>Nova tentativa dentro de 30 segundos.</p>}
 {data&&s&&<>
 <div className="at-metrics">{(Object.keys(names) as Key[]).map(k=><button type="button" key={k} aria-pressed={metric===k} onClick={()=>set(k)}>
 {names[k]}<span>{k==='t'?fmt(t,' °C'):k==='h'?fmt(h,' %'):fmt(a&&(fresh||s.state==='sensor_error')?a.adc*100/4095:null,' %')}</span></button>)}</div>
 <div className="at-line"><span>{comfort} · Orvalho ≈ {fmt(alpha==null?null:243.12*alpha/(17.62-alpha),' °C')}</span><small>Referência do OLED · 18–26 °C / 35–65 %</small></div>
 </>}
 <div className="at-line at-head"><h2>Histórico</h2><div>{['24h','7d','90d'].map(p=><button key={p} aria-pressed={p===period} onClick={()=>{if(period!==p){save(null);fail(false);choose(p)}}}>{p}</button>)}</div></div>
 {data&&<Trend key={period+metric} data={data} k={metric}/>}
 {a&&<footer><small>Última leitura · {stamp(a.ts)} · {s?.ageSeconds!=null?duration(s.ageSeconds):'—'} antes da atualização</small>
 <small>Wi-Fi {a.rssi} dBm · ESP32 ativo há {duration(a.uptime)} · ADC {a.adc}</small></footer>}
 </section>
}
