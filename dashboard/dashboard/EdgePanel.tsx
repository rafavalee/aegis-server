import {hosts} from './perimeter';
import type {Edge} from './edge';

const n=(v:number)=>v.toLocaleString('pt-PT');
const utc=(v:number)=>new Date(v*1000).toISOString().slice(0,16).replace('T',' ');
export default function EdgePanel({data:d}:{data?:Edge}){
  if(!d)return <p role="status">HTTP e Analytics sem leitura recente. Verifica aegis-edge.timer.</p>;
  return <div className="edge-board">
    <h3>Disponibilidade HTTP</h3>
    <small>{utc(d.at)} UTC · GET / a partir do servidor · Últimas 24 verificações, da mais antiga à mais recente</small>
    {d.probes.map((p,i)=><section key={i} className="shield-case">
      <strong>{hosts[i]}</strong>
      <p className={p.code===p.expected?'':'edge-warn'}>{p.code?'HTTP '+p.code:'Sem resposta'} · Esperado {p.expected} · {p.ms??'—'} ms · {p.failures} falhas consecutivas</p>
      <div className="edge-strip">{p.series.map((c,j)=><span key={j} title={String(c||'Sem resposta')} data-ok={c===p.expected}>{c===p.expected?'✓':'×'}</span>)}</div>
      {i===1&&<small>O gateway recusa a raiz com 404. Esta verificação não abre nem valida PDFs.</small>}
    </section>)}
    <h3>Tráfego HTTP</h3>
    <small>Estimativas da Cloudflare · 24 h até {utc(d.end)} UTC · Inclui pedidos de monitorização que passam pela Cloudflare.</small>
    {d.traffic.map((m,i)=>{
      const max=Math.max(1,...(m.trend??[]).map(t=>t.value));
      return <section key={i} className="shield-case"><strong>{hosts[i]}</strong>
      {m.day&&m.recent?<><dl>{['Pedidos','Transferência','4xx','5xx'].map((l,k)=><div key={l}><dt>{l}</dt><dd>{[n(m.day!.requests),n(Math.round(m.day!.bytes/1024))+' KiB',n(m.day!.e4),n(m.day!.e5)][k]}</dd></div>)}</dl>
      <p>Últimos 15 min · {n(m.recent.requests)} pedidos · {n(m.recent.e5)} respostas 5xx · {m.baseline==null?'A calcular a mediana':'Mediana '+n(m.baseline)} {m.spike&&<strong className="edge-warn"> · Pico de pedidos</strong>}</p>
      <svg viewBox="0 0 864 65" role="img" aria-label="Pedidos por janela móvel de 15 minutos nas últimas 24 horas">{m.trend.map(t=><line key={t.at} x1={862-(d.end-t.at)/100} x2={862-(d.end-t.at)/100} y1="64" y2={63-61*t.value/max} stroke="currentColor" strokeWidth="2"><title>{utc(t.at)} UTC · {n(t.value)}</title></line>)}</svg>
      <small>24 h de histórico · Janelas móveis de 15 min · Máximo {n(max===1&&!m.trend.some(t=>t.value)?0:max)} pedidos</small></>:<p>Analytics · {m.error??'Sem dados'}</p>}</section>;
    })}
    <h3>Eventos de segurança</h3>
    <small>24 h · Amostra por zona, incluindo subdomínios · Até 1 000 registos mais recentes por zona.</small>
    {d.waf.map((w,i)=><section key={i} className="shield-case"><strong>{hosts[i*2]}</strong>
      <p>{w.total==null?'Eventos indisponíveis · '+(w.error??'sem leitura'):n(w.total)+' registos na amostra'+(w.total===1000?' · Limite atingido':'')}</p>
      <dl>{Object.entries(w.actions??{}).map(([k,v])=><div key={k}><dt>{k}</dt><dd>{n(v)}</dd></div>)}</dl></section>)}
  </div>;
}
