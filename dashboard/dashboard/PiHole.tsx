import {dnsSample,slotUTC} from './shield';
import ShieldPanel from './ShieldPanel';
import Posture from './Posture';
import { useEffect, useState } from 'react';

type Counts = Record<string, number>;
type Rank = { domain?: string; ip?: string; name?: string; port?: number; count: number };
type Slot = { timestamp: number; total: number; blocked: number; cached: number; forwarded: number };
type Query = { id: number; time: number; type: string; domain: string; client: { ip: string; name?: string }; status: string; reply?: {time?: number; type?: string} };
type Data = {
  summary?: { queries: { total:number; blocked:number; percent_blocked:number; unique_domains:number; cached:number; forwarded:number;
    frequency:number; types:Counts; status:Counts; replies:Counts }; clients:{active:number;total:number}; gravity:{domains_being_blocked:number;last_update:number} };
  blocking?: { blocking:string }; history?: { history:Slot[] };
  clientHistory?: { clients:Record<string,{name:string|null}>; history:{timestamp:number;data:Counts}[] };
  allowed?:{ domains:Rank[] }; blocked?:{ domains:Rank[] }; clients?:{ clients:Rank[] };
  blockedClients?:{ clients:Rank[] }; upstreams?:{ upstreams:Rank[] }; log?:{ queries:Query[] };
};
type Snapshot = { data:Data; measuredAt:string; missing:string[] };
const number = new Intl.NumberFormat('pt-PT',{maximumFractionDigits:2});
const format = (v:number|undefined) => typeof v === 'number' ? number.format(v) : '—';
const utc = (seconds:number) => new Date(seconds*1000).toISOString().slice(11,19);
const panels:Record<string,string> = {summary:'resumo',blocking:'filtragem',history:'histórico DNS',clientHistory:'histórico por cliente',
  allowed:'domínios permitidos',blocked:'domínios bloqueados',clients:'clientes',blockedClients:'clientes com bloqueios',upstreams:'destinos DNS',log:'consultas recentes'};

function Ranking({title, rows}:{title:string; rows?:Rank[]}) {
  return <section><h3>{title}</h3>{rows?.length ? <ol>{rows.map((r,i) => <li key={i}>
    <span>{r.domain || r.name || r.ip || 'Desconhecido'}{r.name && r.ip && r.name !== r.ip ? ' · '+r.ip : ''}{r.port && r.port > 0 ? ':'+r.port : ''}</span>
    <b>{format(r.count)}</b></li>)}</ol> : <p>{rows ? 'Sem entradas.' : 'Sem dados.'}</p>}</section>;
}

export default function PiHole() {
  const [tab,setTab]=useState('Overview');
  return <article className="pi-view">
    <header className="heading"><div><span className="eyebrow">Proteção da rede</span><h1>Shield</h1></div></header>
    <div className="shield-nav" role="group" aria-label="Secções do Shield">
      {['Overview','Incidentes','DNS','Containers','Perimeter','Access','Servidor'].map(t=><button key={t} aria-pressed={tab===t} onClick={()=>setTab(t)}>{t}</button>)}
    </div>
    {tab==='DNS'?<DNS/>:tab==='Servidor'?<Posture/>:<ShieldPanel access={tab==='Access'} perimeter={tab==='Perimeter'} containers={tab==='Containers'} incidents={tab==='Incidentes'} open={()=>setTab('Incidentes')}/>}
  </article>;
}

function DNS() {
  const [snapshot,setSnapshot] = useState<Snapshot>();
  const [error,setError] = useState('');
  const [client,setClient] = useState('');
  const [hours,setHours] = useState(24);
  useEffect(() => {
    const controller = new AbortController();
    let timer:number;
    async function refresh() {
      try {
        const response = await fetch('/api/pihole',{signal:controller.signal});
        const value = await response.json();
        if (!response.ok) throw new Error(value.error || 'Falha ao consultar o Pi-hole.');
        setSnapshot(value); setError('');
      } catch (e) {
        if (!controller.signal.aborted) setError(e instanceof Error ? e.message : 'Ligação indisponível.');
      } finally { if (!controller.signal.aborted) timer = window.setTimeout(refresh,15000); }
    }
    refresh();
    return () => {controller.abort();window.clearTimeout(timer);};
  },[]);
  const d = snapshot?.data;
  const q = d?.summary?.queries;
  const clients = d?.clientHistory?.clients ?? {};
  const selected = Object.hasOwn(clients,client) ? client : '';
  const allSlots = selected ? d?.clientHistory?.history.map(s => ({timestamp:s.timestamp,total:s.data[selected] ?? 0,blocked:0})) : d?.history?.history;
  const end = allSlots?.at(-1)?.timestamp;
  const slots = allSlots?.filter(slot => end === undefined || slot.timestamp > end - hours * 3600);
  const periodTotal = slots?.reduce((total,slot) => total + slot.total,0);
  const periodBlocked = selected ? undefined : slots?.reduce((total,slot) => total + slot.blocked,0);
  const peak = Math.max(0,...(slots ?? []).map(s => s.total));
  const max = Math.max(1,peak);
  const sample = dnsSample(q?.total,d?.clients?.clients);
  const metrics = [
    ['Consultas',format(q?.total)],['Bloqueadas',format(q?.blocked)],['Percentagem bloqueada',q ? format(q.percent_blocked)+' %' : '—'],
    ['Domínios na lista de bloqueio',format(d?.summary?.gravity.domains_being_blocked)],['Clientes ativos',format(d?.summary?.clients.active)],
    ['Domínios consultados',format(q?.unique_domains)],['Encaminhadas',format(q?.forwarded)],['Cache e respostas locais',format(q?.cached)],
    ['Consultas por segundo',format(q?.frequency)]
  ];
  function distribution(counts?:Counts) {
    return counts && Object.entries(counts).filter(([,count])=>count>0).sort((a,b)=>b[1]-a[1]).map(([domain,count])=>({domain,count}));
  }
  const blocking = d?.blocking?.blocking;
  return <section>
    <h2>Atividade DNS · 24 horas</h2>
    {snapshot && <small>Última consulta às {utc(Date.parse(snapshot.measuredAt)/1000)} UTC</small>}
    {error && <p className="notice" role="alert">{error}</p>}
    {!snapshot && !error && <p role="status">A consultar o Pi-hole…</p>}
    {snapshot && d && <>
      {snapshot.missing.length > 0 && <p className="notice">Dados indisponíveis · {snapshot.missing.map(k=>panels[k] ?? k).join(', ')}</p>}
      <p>Filtragem na última leitura · <strong>{blocking === 'enabled' ? 'Ativa' : blocking === 'disabled' ? 'Desativada' : 'Desconhecida'}</strong></p>
      {!error && sample==='local' && <p className="notice">Na última leitura, todas as consultas das 24 horas anteriores vieram do próprio Pi-hole. Ainda não há evidência de tráfego DNS de outros dispositivos.</p>}
      {!error && sample==='empty' && <p className="notice">Sem consultas DNS nas 24 horas anteriores à última leitura.</p>}
      <dl className="host-grid pi-metrics">{metrics.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      <div className="section-heading"><h2>Tráfego DNS</h2><label>Intervalo <select value={hours} onChange={e=>setHours(Number(e.target.value))}><option value={1}>1 hora</option><option value={6}>6 horas</option><option value={24}>24 horas</option></select></label><label>Cliente <select value={selected} onChange={e=>setClient(e.target.value)}>
        <option value="">Toda a rede</option>{Object.entries(clients).map(([ip,c])=><option key={ip} value={ip}>{c.name ? c.name+' · ' : ''}{ip}</option>)}</select></label></div>
      {slots?.length ? <figure><p className="pi-key"><span><i/>{selected ? 'Consultas' : 'Permitidas'}</span>{!selected && <span><i/>Bloqueadas</span>}</p><div className="pi-chart" role="img" aria-label={'Consultas DNS por intervalo, com pico de '+format(peak)+'. Os valores estão na tabela abaixo.'}>{slots.map(s=><div key={s.timestamp} title={slotUTC(s.timestamp)+' UTC · '+s.total+' consultas'+(selected ? '' : ' · '+s.blocked+' bloqueadas')}
        style={{height:(100*s.total/max)+'%'}}>{s.total>0 && <i style={{height:(100*s.blocked/s.total)+'%'}}/>}</div>)}</div>
        <figcaption>{slotUTC(slots[0].timestamp)} – {slotUTC(slots[slots.length-1].timestamp)} UTC · {format(periodTotal)} consultas{periodBlocked !== undefined && ` · ${format(periodBlocked)} bloqueadas`} · Pico de {format(peak)} {peak===1?'consulta':'consultas'} por intervalo</figcaption>
        <details><summary>Valores por intervalo</summary><div className="table-wrap" tabIndex={0} role="group" aria-label="Tabela, desliza para o lado"><table><thead><tr><th>Hora UTC</th><th>Total</th>{!selected && <th>Bloqueadas</th>}</tr></thead><tbody>
          {slots.map(s=><tr key={s.timestamp}><td>{slotUTC(s.timestamp)}</td><td>{s.total}</td>{!selected && <td>{s.blocked}</td>}</tr>)}</tbody></table></div></details>
      </figure> : <p>Sem histórico disponível.</p>}
      <div className="pi-ranks">
        <Ranking title="Domínios permitidos" rows={d.allowed?.domains}/><Ranking title="Domínios bloqueados" rows={d.blocked?.domains}/>
        <Ranking title="Clientes mais ativos" rows={d.clients?.clients}/><Ranking title="Clientes com mais bloqueios" rows={d.blockedClients?.clients}/>
        <Ranking title="Destinos DNS" rows={d.upstreams?.upstreams}/><Ranking title="Tipos de consulta" rows={distribution(q?.types)}/>
        <Ranking title="Respostas DNS" rows={distribution(q?.replies)}/><Ranking title="Estados das consultas" rows={distribution(q?.status)}/>
      </div>
      <h2>Últimas 50 consultas</h2>{d.log?.queries?.length ? <div className="table-wrap" tabIndex={0} role="group" aria-label="Tabela, desliza para o lado"><table><thead><tr>{['Hora UTC','Tipo','Domínio','Cliente','Estado','Resposta','Duração'].map(h=><th key={h}>{h}</th>)}</tr></thead>
        <tbody>{d.log.queries.map(r=><tr key={r.id}><td>{utc(r.time)}</td><td>{r.type}</td><td>{r.domain}</td><td>{r.client.name || r.client.ip}</td>
          <td>{r.status}</td><td>{r.reply?.type ?? '—'}</td><td>{typeof r.reply?.time === 'number' ? format(r.reply.time*1000)+' ms' : '—'}</td></tr>)}</tbody></table></div> : <p>Sem consultas disponíveis.</p>}
    </>}
  </section>;
}
