import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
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
type LiveSnapshot = {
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

function Live() {
  const [snapshot, setSnapshot] = useState<LiveSnapshot>();
  const [connection, setConnection] = useState<'connecting' | 'online' | 'offline'>('connecting');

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

  return <>
    <section className="hero">
      <div className="hero-art" aria-hidden="true"><i /><i /><i /><b /></div>
      <div className="hero-content">
        <div className={`connection ${connection}`} role="status"><i />{label[connection]}</div>
        <h1>Estado da<br />infraestrutura<span>.</span></h1>
        <p>Consulta a resposta atual dos serviços e o histórico das sondas.</p>
      </div>
    </section>
    {snapshot && !snapshot.available && <p className="notice" role="status">As leituras automáticas estão temporariamente indisponíveis.</p>}
    <div className="live-grid">
      {snapshot?.services.map(({ service, reading, stale }) => {
        const state = severity(reading, stale);
        const history = snapshot?.timeline.filter(row => row.service === service).reverse() ?? [];
        return <section className="panel service" key={service}>
          <div className="service-top"><div><p>{service === 'nextcloud' ? 'Cloud privada' : 'Base de dados'}</p>
            <h2>{names[service]}</h2></div><span className={`pill ${state}`}>{states[state]}</span></div>
          <div className="latency">{reading?.duration_ms ?? '—'} <small>ms</small></div>
          <p>Tempo da última leitura</p>
          <div className="pulse-strip" aria-hidden="true">{history.map(row => <span key={row.id} className={row.state} />)}</div>
          {reading && <p className="timestamp">Última leitura às {time.format(new Date(reading.observed_at))} UTC
            {stale && ' · Leitura desatualizada'}</p>}
        </section>;
      })}
    </div>
    {snapshot && snapshot.timeline.length > 0 && <section className="panel chronology">
      <div className="section-heading"><h2>Leituras recentes</h2><small>UTC</small></div>
      <div className="table-wrap"><table>
        <thead><tr><th>Hora</th><th>Serviço</th><th>Estado</th><th>Observação</th><th>Tempo</th></tr></thead>
        <tbody>{snapshot.timeline.map(row => <tr key={row.id}>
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
          <p className="count">{report[strategy].length} <small>incidente(s)</small></p>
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
  const [view, setView] = useState<'live' | 'ensaios'>('live');
  return <main>
    <header className="topbar">
      <div className="brand"><div className="brand-mark" aria-hidden="true">A</div><div>
        <strong>AEGIS</strong><span>Central de operações</span>
      </div></div>
      <nav aria-label="Vistas">
        <button type="button" aria-pressed={view === 'live'} onClick={() => setView('live')}>Em direto</button>
        <button type="button" aria-pressed={view === 'ensaios'} onClick={() => setView('ensaios')}>Ensaios</button>
      </nav>
    </header>
    {view === 'live' ? <Live /> : <Ensaios />}
  </main>;
}

createRoot(document.getElementById('root')!).render(<App />);
