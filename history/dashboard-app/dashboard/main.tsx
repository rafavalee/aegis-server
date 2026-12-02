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

function App() {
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

  return <main>
    <header><strong>AEGIS</strong><span>Infraestrutura e segurança</span></header>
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
  </main>;
}

createRoot(document.getElementById('root')!).render(<App />);
