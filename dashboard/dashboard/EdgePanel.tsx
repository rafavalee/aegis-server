import {useState} from 'react';
import {hosts,type Report} from './perimeter';
import {commonCause,type Edge} from './edge';
import {world} from './world';

const num=(n:number)=>n.toLocaleString('pt-PT',{maximumFractionDigits:2});
const fmt=(n?:number|null,unit='')=>n==null?'—':num(n)+unit;
const utc=(n:number)=>new Date(n*1000).toISOString().slice(5,16).replace('T',' ');
const rate=(s?:{ok:number;n:number})=>s?.n?fmt(100*s.ok/s.n,'%'):'—';
const change=(v?:number,prev?:number|null)=>v==null||prev==null?'Sem comparação':prev===0?'Anterior · 0':(v>prev?'+':'')+fmt(100*(v-prev)/prev,'%');
const names=new Intl.DisplayNames(['pt-PT'],{type:'region'});
const country=(k:string)=>k==='XX'?'Desconhecido':/^[A-Z]{2}$/.test(k)?names.of(k)??k:k;
const ordered=(v:Record<string,number>)=>Object.entries(v).sort((a,b)=>b[1]-a[1]);
const action:Record<string,string>={block:'Bloqueio',log:'Registo',challenge:'Desafio',managed_challenge:'Desafio gerido',jschallenge:'Desafio JS',skip:'Ignorar',allow:'Permitir',other:'Outras'};

function Bars({values,label=String}:{values?:Record<string,number>;label?:(k:string)=>string}){
  if(!values)return <small>Dados indisponíveis.</small>;
  const rows=ordered(values);
  const max=Math.max(1,...Object.values(values));
  return <div className="ei-list">{rows.length?rows.map(([k,v])=><div key={k}>
    <span>{label(k)}</span><svg viewBox="0 0 100 5" preserveAspectRatio="none" aria-hidden="true"><rect width="100" height="5" fill="var(--rule)"/><rect width={100*v/max} height="5" fill="var(--accent)"/></svg><b>{num(v)}</b>
  </div>):<small>Sem registos.</small>}</div>;
}
function Geo({values}:{values:Record<string,number>}){
  const [focus,set]=useState('');
  const k=focus||ordered(values)[0]?.[0];
  const max=Math.max(1,...Object.values(values));
  return <><div className="ei-map">
    <svg viewBox="0 0 1800 750" aria-label="Pedidos por país nas últimas 24 horas" role="img" onPointerLeave={()=>set('')}>
      {Object.entries(world).map(([id,path])=><path key={id} d={path} onPointerEnter={()=>set(id)}
        fill={id===k?'var(--green)':values[id]?'var(--accent)':'var(--rule)'} stroke="var(--paper)" strokeWidth="1.5"
        fillOpacity={id===k?1:values[id]?0.3+0.7*Math.sqrt(values[id]/max):.68}>
        <title>{country(id)} · {fmt(values[id])}</title></path>)}
    </svg>
    <div><small>{k?country(k)+' · '+fmt(values[k]):'Sem pedidos'}</small><Bars values={values} label={country}/></div>
  </div><small>País estimado do pedido · Mapa simplificado, Natural Earth. A lista inclui territórios sem contorno visível.</small></>;
}
function Chart({d,i}:{d:Edge;i:number}){
  const [latency,toggle]=useState(false);
  const [cursor,move]=useState(-1);
  const p=d.probes[i],m=d.traffic[i];
  const end=latency?d.at:d.end;
  const points=latency?(p.timeline??[]).map(([at,c,ms])=>({at,value:c===p.expected?ms:null,code:c})):
    (m.trend??[]).map(t=>({...t,code:null}));
  const max=Math.max(0,...points.map(x=>x.value??0));
  const pos=(at:number)=>996-(end-at)*992/86400;
  const index=cursor<0?points.length-1:Math.min(cursor,points.length-1);
  const pick=points[index],unit=latency?' ms':' pedidos';
  return <div className="ei-chart">
    <header><h3>Últimas 24 h</h3><div>{['Pedidos','Latência'].map((l,j)=><button key={l} aria-pressed={latency===!!j} onClick={()=>{toggle(!!j);move(-1)}}>{l}</button>)}</div></header>
    {pick?<><small>{utc(pick.at)} UTC · {fmt(pick.value,unit)} {latency&&(' · '+(pick.code?'HTTP '+pick.code:'Sem resposta'))} · Máx. {fmt(max,unit)}</small>
    <svg viewBox="0 0 1000 155" preserveAspectRatio="none" onPointerMove={e=>{
        const box=e.currentTarget.getBoundingClientRect(),x=(e.clientX-box.left)*1000/box.width;
        move(points.reduce((best,t,j)=>Math.abs(pos(t.at)-x)<Math.abs(pos(points[best].at)-x)?j:best,0));
      }} onPointerLeave={()=>move(-1)}>
      {[12,57,102,147].map(y=><path key={y} d={'M0 '+y+'H1000'} stroke="var(--rule)"/>)}
      {points.map((t,j)=><line key={j} x1={pos(t.at)} x2={pos(t.at)} y1="147" y2={t.value==null?136:145-133*t.value/Math.max(1,max)}
        stroke={t.value==null?'var(--red)':j===index?'var(--ink)':latency?'var(--accent)':'var(--green)'} strokeWidth={j===index?4:2.4}/>)}
    </svg>
    <input type="range" min="0" max={points.length-1} aria-label="Explorar leituras" value={index} onChange={e=>move(+e.target.value)}/>
    <header><small>{utc(end-86400)}</small><small>{utc(end)} UTC</small></header></>:<small>Sem leituras neste intervalo.</small>}
    <small>{latency?'Tempo até aos cabeçalhos. Vermelho indica resposta inesperada ou ausente.':'Janelas móveis de 15 minutos. Os intervalos sem dados ficam em branco.'}</small>
  </div>
}
function download(d:NonNullable<Edge['daily']>){
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([JSON.stringify({...d,zones:[hosts[0],hosts[2]]},null,2)],{type:'application/json'}));
  a.download='AEGIS-'+d.date+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}
export default function EdgePanel({data:d,cloud,open}:{data?:Edge;cloud?:Report;open:()=>void}){
  const [i,select]=useState(0);
  const p=d?.probes[i],m=d?.traffic[i],zone=i===2?1:0,w=d?.waf[zone];
  const reason=d&&commonCause(d,cloud);
  const day=m?.day,s=p?.stats;
  const routes=hosts.map(h=>cloud?.routes[h]??[]);
  const shared=routes.every(r=>r.length===1)&&new Set(routes.map(r=>r[0].ref)).size===1;
  return <section className="shield-check ei">
    <header><div><span className="eyebrow">Shield · Intelligence</span><h2>Perimeter</h2></div>
    <button onClick={open}>Consultar incidentes →</button></header>
    <small>{cloud?(shared?'Túnel partilhado':'Verificar rotas individuais')+' · '+utc(cloud.at)+' UTC':'Estado do túnel por confirmar'} · Seleciona um serviço</small>
    <div className="ei-services">{hosts.map((h,j)=>{
      const x=d?.probes[j];
      return <button key={h} aria-pressed={i===j} onClick={()=>select(j)}>
        <strong>{h}</strong><span className={x&&x.code===x.expected?'ei-good':'ei-bad'}>● {x?.code?'HTTP '+x.code:x?'Sem resposta':'Sem leitura'}</span> · {fmt(x?.ms,' ms')}
        <small>{routes[j].map(r=>r.ref+' · '+r.status).join(', ')||'Rota por confirmar'}</small>
      </button>
    })}</div>
    {reason&&<p role="status" className="ei-bad">{reason}</p>}
    {d&&p&&m&&w?<div key={i}>
    <small>Sonda · {utc(d.at)} UTC · {p.failures} falhas consecutivas · {i===1?'404 esperado na raiz. O PDF não foi testado.':'200 esperado na raiz.'}</small>
    <div className="ei-metrics">{[
      ['Disponibilidade',rate(s),(s?.n??0)+'/288 leituras · anterior '+rate(p.previous)],
      ['Latência média',fmt(s?.mean,' ms'),'P50 '+fmt(s?.p50)+' · P95 '+fmt(s?.p95)+' ms'],
      ['Pedidos',fmt(day?.requests),change(day?.requests,m.previous?.requests)+' · 24 h anteriores'],
      ['Transferência',day?fmt(day.bytes/1048576,' MiB'):'—','4xx '+fmt(day?.e4)+' · 5xx '+fmt(day?.e5)]
    ].map(([l,v,k])=><div key={l}><small>{l}</small><b>{v}</b><small>{k}</small></div>)}</div>
    <small>Disponibilidade nas sondas observadas · Latência das respostas esperadas · Estimativas Cloudflare até {utc(d.end)} UTC, incluindo sondas.</small>
    <div className="ei-cols"><Chart d={d} i={i}/><div><h3>Respostas HTTP</h3><Bars values={day?.codes} label={k=>k==='0'?'Sem código':k}/></div></div>
    <p className={m.spike?'ei-bad':''}>{m.recent?'15 min · '+num(m.recent.requests)+' pedidos · '+num(m.recent.e5)+' respostas 5xx · Mediana '+fmt(m.baseline)+(m.spike?' · Pico detetado':''):'Analytics indisponível'}</p>
    <div className="ei-divider"><h3>Origem do tráfego</h3>{d.geo?.[i]?<Geo values={d.geo[i]!}/>:<p>Países indisponíveis nesta recolha.</p>}</div>
    <div className="ei-cols"><div><h3>Eventos de segurança</h3><small>{hosts[zone*2]} · Zona completa com subdomínios · Amostra de 24 h</small>
    <p>{fmt(w.total)} registos · {w.total===1000?'Limite atingido':'Anterior '+fmt(w.previous)}</p>
    <Bars values={w.actions} label={k=>action[k]??k}/></div>
    <div><h3>Relatório diário</h3>{d.daily?<><p>{d.daily.date} · UTC</p><button onClick={()=>download(d.daily!)}>Descarregar JSON ↓</button><small>Três serviços e duas zonas. Valores em falta ficam a nulo.</small></>:<p>A aguardar o primeiro dia UTC.</p>}
    <small>Telegram HTTP antigo · {d.telegram==='on'?'Ativado para HTTP':d.telegram==='error'?'Erro de envio ou configuração':'Desligado'}</small></div></div>
    </div>:<p role="status">Recolha HTTP indisponível ou desatualizada.</p>}
  </section>;
}
