import { useEffect, useState } from 'react';

const metrics = [
  { key: 'cpu', name: 'CPU em uso', unit: '%', fixedMax: 100 },
  { key: 'ram', name: 'RAM em uso', unit: 'GiB' },
  { key: 'disk', name: 'Disco livre', unit: 'GiB' },
  { key: 'temperature', name: 'Temperatura do CPU', unit: '°C' },
] as const;
type Metric = typeof metrics[number];
type Point = { time: number } & Record<Metric['key'], number | null>;
type Series = { points: Point[]; bucket: number; captured: number };
type Range = '1h' | '24h' | '7d';
const time = new Intl.DateTimeFormat('pt-PT', {timeZone:'UTC', day:'2-digit', month:'2-digit', hour:'2-digit', minute:'2-digit'});
const number = new Intl.NumberFormat('pt-PT', {maximumFractionDigits:1});

function Chart({metric, points}: {metric: Metric; points: Point[]}) {
  const values = points.flatMap(point => point[metric.key] ?? []);
  if (!values.length) return <section><h3>{metric.name}</h3><p>Sem leituras neste intervalo.</p></section>;
  const top = 'fixedMax' in metric ? metric.fixedMax : Math.max(1, Math.ceil(Math.max(...values)));
  const bottom = Math.min(0, ...values);
  const segments: string[][] = [];
  let segment: string[] = [];
  points.forEach((point, index) => {
    const value = point[metric.key];
    if (value === null) { segment = []; return; }
    if (!segment.length) segments.push(segment);
    segment.push(`${index * 400 / Math.max(1, points.length - 1)},${80 - (value - bottom) * 80 / (top - bottom)}`);
  });
  const latest = values.at(-1)!;
  return <section>
    <h3>{metric.name}</h3>
    <p className="history-value">{number.format(latest)} {metric.unit}</p>
    <p className="history-scale">{bottom}–{top} {metric.unit}</p>
    <svg viewBox="0 -3 400 86" preserveAspectRatio="none" aria-hidden="true">
      <path d="M0 0H400M0 40H400M0 80H400" className="history-gridline"/>
      {segments.map((line,index) => line.length === 1
        ? <circle key={index} cx={line[0].split(',')[0]} cy={line[0].split(',')[1]} r="2.5" fill="currentColor"/>
        : <polyline key={index} points={line.join(' ')} fill="none" stroke="currentColor" strokeWidth="1.5" vectorEffect="non-scaling-stroke"/>)}
    </svg>
    <div className="history-scale"><span>{time.format(points[0].time)}</span><span>{time.format(points.at(-1)!.time)}</span></div>
    <p className="history-scale">Mín. {number.format(Math.min(...values))} · Máx. {number.format(Math.max(...values))} {metric.unit}</p>
  </section>;
}

export default function HostHistory() {
  const [range, setRange] = useState<Range>('1h');
  const [data, setData] = useState<Series>();
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    let timer: number;
    async function refresh() {
      try {
        const response = await fetch('/api/servidor/historico?range=' + range, {signal:controller.signal});
        const result = await response.json();
        if (!response.ok) throw new Error(result.error);
        setData(result);
        setError('');
      } catch {
        if (!controller.signal.aborted) setError('Histórico indisponível. A tentar novamente…');
      } finally {
        if (!controller.signal.aborted) timer = window.setTimeout(refresh, 15000);
      }
    }
    refresh();
    return () => {controller.abort();window.clearTimeout(timer);};
  }, [range]);
  return <section className="host-section">
    <div className="section-heading"><h2>Histórico do ASUS</h2>
      <label>Intervalo <select value={range} onChange={event => {setData(undefined);setError('');setRange(event.target.value as Range);}}>
        <option value="1h">1 hora</option><option value="24h">24 horas</option><option value="7d">7 dias</option>
      </select></label></div>
    {error && <p role="status">{error}</p>}
    {data?.captured ? <><p className="history-scale">Médias por {data.bucket < 60000 ? data.bucket / 1000 + ' s' : data.bucket / 60000 + ' min'} · UTC</p>
      <div className="host-history">{metrics.map(metric => <Chart key={metric.key} metric={metric} points={data.points}/>)}</div></> :
      !error && <p role="status">{data ? 'À espera das primeiras medições.' : 'A consultar o histórico…'}</p>}
  </section>;
}
