import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { useReducedMotion } from 'motion/react';
import Topography from './react-bits/Topography';

import PiHole from './PiHole';
import './style.css';

type Service = 'mariadb' | 'nextcloud';
type Event = { id: number; service: Service };
type Incident = { root: Service; events: Event[] };
type Reading = {
  id: number; service: Service; observed_at: string; state: 'up' | 'down' | 'unknown';
  reason: string; http_status: number | null; duration_ms: number;
};
type Report = {
  timeline: Reading[];
  independent: Incident[];
  correlated: Incident[];
  confirmationThreshold: number;
  correlationWindowMs: number;
  delays: Record<Service, { detectionMs: number | null; recoveryMs: number | null }>;
};
type HostSample = {
  measuredAt: string; cpuPercent: number | null; temperature: number | null;
  memory: { used: number; total: number } | null;
  disk: { free: number; total: number } | null;
  dns: { state: 'up' | 'down' | 'unknown'; ms: number | null; detail: string };
};
type LiveSnapshot = {
  host: HostSample | null;
  available: boolean;
  services: { service: Service; stale: boolean; reading: Reading | null }[];
  timeline: Reading[];
};

const names = { mariadb: 'MariaDB', nextcloud: 'Nextcloud' };
const states = { up: 'Disponível', down: 'Indisponível', unknown: 'Desconhecido' };
const reasons: Record<string, string> = {
  ready: 'Resposta normal', container_not_running: 'Contentor parado', query_failed: 'Consulta SQL falhou',
  http_error: 'Erro HTTP', request_failed: 'Sem resposta HTTP', timeout: 'Tempo limite',
};
const time = new Intl.DateTimeFormat('pt-PT', {
  timeZone: 'UTC', hour: '2-digit', minute: '2-digit', second: '2-digit', fractionalSecondDigits: 3,
});
const delay = (ms: number | null) => ms === null ? '—' : `${(ms / 1000).toLocaleString('pt-PT')} s`;

async function get<T>(url: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error('Não foi possível ler os dados do ensaio.');
  return response.json();
}

const numeric = new Intl.NumberFormat('pt-PT', { maximumFractionDigits: 1 });
const gib = (bytes: number) => numeric.format(bytes / 1024 ** 3);

function HostPanel({ host, online }: { host?: HostSample | null; online: boolean }) {
  const metrics = [
    { label: 'CPU em uso', value: host?.cpuPercent != null ? host.cpuPercent + ' %' : '—',
      note: 'Média de todos os núcleos', percent: host?.cpuPercent },
    { label: 'RAM em uso', value: host?.memory ? gib(host.memory.used) + ' GiB' : '—',
      note: host?.memory ? 'de ' + gib(host.memory.total) + ' GiB' : 'Sem leitura',
      percent: host?.memory && 100 * host.memory.used / host.memory.total },
    { label: 'Disco livre · /', value: host?.disk ? gib(host.disk.free) + ' GiB' : '—',
      note: host?.disk ? 'de ' + gib(host.disk.total) + ' GiB' : 'Sem leitura',
      percent: host?.disk && 100 * host.disk.free / host.disk.total },
    { label: 'Temperatura do CPU', value: host?.temperature != null ? numeric.format(host.temperature) + ' °C' : '—',
      note: host?.temperature != null ? 'Sensor interno do processador' : 'Sem leitura do sensor', percent: null },
  ];
  const dns = host?.dns;
  return <section className="host-section">
    <div className="section-heading"><h2>Servidor ASUS</h2><small>{host ? (online ? 'Medido às ' : 'Última medição às ') + time.format(new Date(host.measuredAt)) + ' UTC' : 'A aguardar medição'}</small></div>
    <dl className="host-grid">{metrics.map(item => <div key={item.label}>
      <dt>{item.label}</dt><dd>{item.value}</dd><small>{item.note}</small>
      {item.percent != null && <span className="host-meter" aria-hidden="true"><i style={{width: item.percent + '%'}} /></span>}
    </div>)}</dl>
    <div className="dns-line"><h3>Pi-hole <small>DNS</small></h3>
      <strong className={online ? dns?.state : 'unknown'}>{!online || !dns || dns.state === 'unknown' ? 'Sem medição atual' : dns.state === 'up' ? 'A responder' : 'Consulta falhou'}</strong>
      {dns && <span>pi.hole · {dns.detail}{dns.ms != null && ' · ' + dns.ms + ' ms'}</span>}
    </div>
  </section>;
}
function Live() {
  const [snapshot, setSnapshot] = useState<LiveSnapshot>();
  const [connection, setConnection] = useState<'connecting' | 'online' | 'offline'>('connecting');
  const [focused, setFocused] = useState<Service | 'all'>('all');
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    let client: WebSocket;
    let retry: number;
    let stopped = false;
    function connect() {
      const url = new URL('/live', window.location.href);
      url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
      client = new WebSocket(url);
      client.onopen = () => setConnection('online');
      client.onmessage = event => setSnapshot(JSON.parse(event.data));
      client.onerror = () => client.close();
      client.onclose = () => {
        if (stopped) return;
        setConnection('offline');
        retry = window.setTimeout(connect, 2500);
      };
    }
    connect();
    return () => {
      stopped = true;
      window.clearTimeout(retry);
      client.close();
    };
  }, []);

  const label = { connecting: 'A ligar', online: 'Ligação em direto', offline: 'A tentar restabelecer a ligação' };
  const usable = snapshot?.available && connection === 'online';
  const severity = (reading: Reading | null, stale: boolean) => stale || !usable ? 'unknown' : reading?.state ?? 'unknown';
  const services = snapshot?.services ?? [];
  const dnsState = connection === 'online' ? snapshot?.host?.dns.state : 'unknown';
  const unavailable = dnsState === 'down' || services.some(({ reading, stale }) => severity(reading, stale) === 'down');
  const healthy = dnsState === 'up' && services.length > 0 && services.every(({ reading, stale }) => severity(reading, stale) === 'up');
  const displayed = snapshot?.timeline.filter(row => focused === 'all' || row.service === focused) ?? [];

  return <>
    <section className={`hero ${unavailable ? 'hero-alert' : ''}`}>
      <div className="hero-content">
        <div className={`connection ${connection}`} role="status"><i />{label[connection]}</div>
        <h1>Atlas da<br /><em>rede.</em></h1>
        <p>{unavailable ? 'Há serviços indisponíveis.' : healthy ? 'Os serviços monitorizados estão operacionais.' : 'A aguardar leituras recentes das sondas.'}</p>
      </div>
      <div className="map-sheet">
        <div className="terrain" aria-hidden="true">
          {reduceMotion === false && <Topography
            color={unavailable ? '#ffa271' : '#cad3a8'} lineCount={32} lineWidth={1.15}
            speed={0.32} elevation={1.2} detail={0.4} glow={0.3} dpr={1}
            mouseInteraction={false} clickEffect="none" markers="plus" intro={false}
          />}
        </div>
      </div>
    </section>
    <HostPanel host={snapshot?.host} online={connection === 'online'} />
    {snapshot && !snapshot.available && <p className="notice" role="status">As leituras automáticas estão temporariamente indisponíveis.</p>}
    {services.length > 0 && <section className="dependency-view">
      <div className="section-heading"><h2>Sondas</h2>
        {focused !== 'all' && <button className="reset-view" type="button" onClick={() => setFocused('all')}>Ver todas as leituras</button>}
      </div>
      <div className="live-grid">
      {services.map(({ service, reading, stale }) => {
        const state = severity(reading, stale);
        const history = snapshot?.timeline.filter(row => row.service === service).reverse() ?? [];
        const maxDuration = Math.max(1, ...history.map(row => row.duration_ms));
        return <div className="map-item" key={service}>
          <button type="button" className={`panel service ${state}`}
            aria-pressed={focused === service} onClick={() => setFocused(focused === service ? 'all' : service)}>
          <span className="service-top"><span><span className="service-kind">{service === 'nextcloud' ? 'Cloud privada' : 'Base de dados'}</span>
            <strong className="service-name">{names[service]}</strong></span><span className={`pill ${state}`}>{states[state]}</span></span>
          <span className="latency">{reading?.duration_ms ?? '—'} <small>ms</small></span>
          <span className="latency-label">Duração da última sondagem</span>
          {history.length > 0 && <>
            <span className="chart-caption">{history.length} {history.length === 1 ? 'leitura' : 'leituras'} · da mais antiga à mais recente</span>
            <span className="pulse-strip" aria-hidden="true">{history.map(row => <span key={row.id}
              title={`${time.format(new Date(row.observed_at))} UTC · ${row.duration_ms} ms · ${states[row.state]}`}
              className={row.state} style={{ height: `${100 * row.duration_ms / maxDuration}%` }} />)}</span>
            <span className="latency-label">Máximo observado · {Math.max(...history.map(row => row.duration_ms))} ms</span>
          </>}
          {reading && <span className="timestamp">Última leitura às {time.format(new Date(reading.observed_at))} UTC
            {stale && ' · Leitura desatualizada'}</span>}
          </button>
        </div>;
      })}
      </div>
    </section>}
    {displayed.length > 0 && <section className="panel chronology">
      <div className="section-heading"><h2>{focused === 'all' ? 'Leituras recentes' : `Leituras de ${names[focused]}`}</h2><small>UTC</small></div>
      <div className="table-wrap"><table>
        <thead><tr><th>Hora</th><th>Serviço</th><th>Estado</th><th>Observação</th><th>Tempo</th></tr></thead>
        <tbody>{displayed.map(row => <tr key={row.id}>
          <td>{time.format(new Date(row.observed_at))}</td><td>{names[row.service]}</td>
          <td className={row.state}>{states[row.state]}</td>
          <td>{reasons[row.reason] ?? row.reason}{row.http_status !== null && ` · HTTP ${row.http_status}`}</td>
          <td>{row.duration_ms} ms</td>
        </tr>)}</tbody>
      </table></div>
    </section>}
  </>;
}

function Ensaios() {
  const [runs, setRuns] = useState<string[]>();
  const [run, setRun] = useState('');
  const [report, setReport] = useState<Report>();
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<Incident>();

  useEffect(() => {
    const controller = new AbortController();
    get<string[]>('/api/ensaios', controller.signal).then(items => {
      setRuns(items);
      setRun(items[0] ?? '');
    }).catch((failure: Error) => {
      if (!controller.signal.aborted) setError(failure.message);
    });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!run) return;
    const controller = new AbortController();
    get<Report>(`/api/ensaios/${encodeURIComponent(run)}`, controller.signal).then(data => {
      setReport(data);
      setSelected(data.correlated[0]);
    }).catch((failure: Error) => {
      if (!controller.signal.aborted) setError(failure.message);
    });
    return () => controller.abort();
  }, [run]);

  return <>
    <section className="heading">
      <div><h1>Incidentes</h1><p>Compara a deteção a partir das mesmas leituras.</p></div>
      {runs && runs.length > 0 && <label>Ensaio<select value={run} onChange={event => {
        setError(''); setReport(undefined); setSelected(undefined); setRun(event.target.value);
      }}>
        {runs.map(id => <option key={id} value={id}>{id}</option>)}
      </select></label>}
    </section>
    {error && <p role="alert">{error}</p>}
    {!error && !report && <p role="status">{runs?.length === 0 ? 'Ainda não há ensaios registados.' : 'A carregar…'}</p>}
    {report && <>
      <div className="strategies">
        {(['independent', 'correlated'] as const).map(strategy => <section className="panel" key={strategy}>
          <h2>{strategy === 'independent' ? 'Monitorização independente' : 'Correlação por dependências'}</h2>
          <p className="count">{report[strategy].length} <small>{report[strategy].length === 1 ? 'incidente' : 'incidentes'}</small></p>
          {report[strategy].map(incident => <button key={incident.events[0].id} type="button"
            aria-pressed={selected === incident} onClick={() => setSelected(incident)}>
            {names[incident.root]} <span>#{incident.events[0].id}</span>
          </button>)}
        </section>)}
      </div>
      {selected && <section className="panel detail">
        <h2>{names[selected.root]} indisponível</h2>
        {selected.events.length > 1 && <p>Causa provável: {names[selected.root]}. Serviço associado: {
          selected.events.slice(1).map(event => names[event.service]).join(', ')
        }.</p>}
        <p>Leituras que abriram o incidente: {selected.events.map(event => `#${event.id}`).join(', ')}.</p>
        <p>Falha confirmada em {delay(report.delays[selected.root].detectionMs)} · Recuperação confirmada em {
          delay(report.delays[selected.root].recoveryMs)
        }</p>
      </section>}
      <section className="panel chronology">
        <h2>Cronologia <small>UTC</small></h2>
        <p>{report.confirmationThreshold} leituras consecutivas · Janela de correlação de {delay(report.correlationWindowMs)}</p>
        <div className="table-wrap"><table>
          <thead><tr><th>#</th><th>Hora</th><th>Serviço</th><th>Estado</th><th>Observação</th><th>Tempo</th></tr></thead>
          <tbody>{report.timeline.map(reading => <tr key={reading.id}
            className={selected?.events.some(event => event.id === reading.id) ? 'highlight' : ''}>
            <td>{reading.id}</td><td>{time.format(new Date(reading.observed_at))}</td>
            <td>{names[reading.service]}</td><td className={reading.state}>{states[reading.state]}</td>
            <td>{reasons[reading.reason] ?? reading.reason}{reading.http_status !== null && ` · HTTP ${reading.http_status}`}</td>
            <td>{reading.duration_ms} ms</td>
          </tr>)}</tbody>
        </table></div>
      </section>
    </>}
  </>;
}

function App() {
  const [view, setView] = useState<'live' | 'ensaios' | 'pihole'>('live');
  return <main>
    <header className="topbar">
      <div className="brand"><div className="brand-mark" aria-hidden="true"><i /><i /><i /></div><div>
        <strong>Aegis</strong><span>Observatório de infraestrutura</span>
      </div></div>
      <nav aria-label="Vistas">
        <button type="button" aria-pressed={view === 'live'} onClick={() => setView('live')}>Em direto</button>
        <button type="button" aria-pressed={view === 'pihole'} onClick={() => setView('pihole')}>Pi-hole</button>
        <button type="button" aria-pressed={view === 'ensaios'} onClick={() => setView('ensaios')}>Ensaios</button>
      </nav>
    </header>
    {view === 'live' ? <Live /> : view === 'pihole' ? <PiHole /> : <Ensaios />}
  </main>;
}

createRoot(document.getElementById('root')!).render(<App />);




