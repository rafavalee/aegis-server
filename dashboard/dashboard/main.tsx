import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { useReducedMotion } from 'motion/react';
import Topography from './react-bits/Topography';

import HostHistory from './HostHistory';
import CoreInventory from './CoreInventory';
import Recovery from './Recovery.tsx';
import RecoveryDrills from './RecoveryDrills';
import Usage from './Usage';
import Health from './Health';
import Fleet from './Fleet';
import { Page, view as page } from './lazy';
import Notices from './Notices';
import { Command, modules, Symbol } from './Sovereign';
import type { Theme, View } from './Sovereign';
import './style.css';
import './sovereign.css';
const Atmosphere = page(() => import('./Atmosphere'));
const PiHole = page(() => import('./PiHole.tsx'));
const AccessDetails = page(() => import('./AccessDetails'));
const Intelligence = page(() => import('./Intelligence'));
const Autonomy = page(() => import('./Autonomy'));

type DnsEvent = {id: number; time: number; domain: string; status: string};
type Service = 'mariadb' | 'nextcloud';
type Event = { id: number; service: Service };
type Incident = { root: Service; events: Event[]; unexplained?: boolean };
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
  measuredAt: string; cpuPercent: number | null; temperature: number | null; uptimeSeconds?: number | null;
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
  const uptime = host?.uptimeSeconds;
  const metrics = [
    { label: 'CPU em uso', value: host?.cpuPercent != null ? host.cpuPercent + ' %' : '—',
      note: 'Média de todos os núcleos', percent: host?.cpuPercent },
    { label: 'RAM em uso', value: host?.memory ? gib(host.memory.used) + ' GiB' : '—',
      note: host?.memory ? 'de ' + gib(host.memory.total) + ' GiB' : 'Sem leitura',
      percent: host?.memory && 100 * host.memory.used / host.memory.total },
    { label: 'Disco livre · /', value: host?.disk ? gib(host.disk.free) + ' GiB' : '—',
      note: host?.disk ? 'de ' + gib(host.disk.total) + ' GiB' : 'Sem leitura',
      percent: host?.disk && 100 * host.disk.free / host.disk.total },
    { label: 'Tempo ligado', value: uptime != null ? Math.floor(uptime / 86400) + ' d ' + Math.floor(uptime % 86400 / 3600) + ' h ' + Math.floor(uptime % 3600 / 60) + ' min' : '—',
      note: 'Desde o arranque do Debian', percent: null },
    { label: 'Temperatura do CPU', value: host?.temperature != null ? numeric.format(host.temperature) + ' °C' : '—',
      note: host?.temperature != null ? 'Sensor interno do processador' : 'Sem leitura do sensor', percent: null },
  ];
  const dns = host?.dns;
  return <section className="host-section">
    <div className="section-heading"><h2>Servidor ASUS</h2><small>{host ? (online ? 'Medido às ' : 'Última medição às ') + time.format(new Date(host.measuredAt)) + ' UTC' : 'A aguardar medição'}</small></div>
    <dl className="host-grid">{metrics.map(item => <div key={item.label}>
      <dt>{item.label}</dt><dd>{item.value}</dd><dd className="host-note">{item.note}
      {item.percent != null && <span className="host-meter" aria-hidden="true"><i style={{width: item.percent + '%'}} /></span>}</dd>
    </div>)}</dl>
    <div className="dns-line"><h3>Pi-hole <small>DNS</small></h3>
      <strong className={online ? dns?.state : 'unknown'}>{!online || !dns || dns.state === 'unknown' ? 'Sem medição atual' : dns.state === 'up' ? 'A responder' : 'Consulta falhou'}</strong>
      {dns && <span>pi.hole · {dns.detail}{dns.ms != null && ' · ' + dns.ms + ' ms'}</span>}
    </div>
  </section>;
}
function Live({ overview, navigate, allowed }: { overview: boolean; navigate: (view: View) => void; allowed: View[] }) {
  const [snapshot, setSnapshot] = useState<LiveSnapshot>();
  const [connection, setConnection] = useState<'connecting' | 'online' | 'offline'>('connecting');
  const [focused, setFocused] = useState<Service | 'all'>('all');
  const reduceMotion = useReducedMotion();
  const [dnsEvents, setDnsEvents] = useState<DnsEvent[]>([]);
  const [dnsUnavailable, setDnsUnavailable] = useState(false);

  useEffect(() => {
    if (overview) return;
    const controller = new AbortController();
    let timer: number;
    async function refresh() {
      try {
        setDnsEvents(await get<DnsEvent[]>('/api/pihole/eventos', controller.signal) ?? []);
        setDnsUnavailable(false);
      } catch {
        if (!controller.signal.aborted) {
          setDnsUnavailable(true);
          setDnsEvents([]);
        }
      } finally {
        if (!controller.signal.aborted) timer = window.setTimeout(refresh, 15000);
      }
    }
    refresh();
    return () => {controller.abort();window.clearTimeout(timer);};
  }, [overview]);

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
      client.onclose = event => {
        if (event.code === 1008) { window.location.assign('/login'); return; }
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

  const timeline = [
    ...displayed.map(row => ({ ...row, time: Date.parse(row.observed_at) })),
    ...(!overview && focused === 'all' ? dnsEvents : []),
  ].sort((a,b) => b.time - a.time);

  const terrain = (
    <div className="map-sheet sovereign-terrain" aria-hidden="true"><div className="terrain">
        {reduceMotion === false && <Topography color={unavailable ? '#e58e96' : '#b4a4d6'}
          lineCount={26} lineWidth={1.1} speed={0.32} elevation={1.2} detail={0.4}
          glow={0.3} dpr={1} mouseInteraction={false} clickEffect="none" markers="plus" intro={false}/>}
      </div></div>
  );

  return <>
    {overview ? <>
      <section className="sovereign-hero">
        <div className="hero-copy">
          <span className="eyebrow">Private Infrastructure Platform</span>
          <h1>Entirely yours.<br/><em>By design.</em></h1>
          <p>Os teus dados, serviços e rede privada num só lugar.</p>
          <div className="hero-meta"><code>aegis-server</code><span className={`connection ${connection === 'online' && !healthy ? 'waiting' : connection}`} role="status"><i />{connection !== 'online' ? label[connection] : unavailable ? 'Serviço indisponível' : healthy ? 'Sondas operacionais' : 'A aguardar telemetria'}</span></div>
        </div>
        {terrain}
      </section>
      <section className="ecosystem">
        <h2>Ecossistema</h2>
        <div className="module-grid">{modules.filter(item=>item.id !== 'live' && item.id !== 'ensaios' && allowed.includes(item.id)).map(item=>
          <button type="button" key={item.id} onClick={()=>navigate(item.id)}><Symbol path={item.icon}/><span><strong>{item.name}</strong><small>{item.detail}</small></span><span aria-hidden="true">↗</span></button>)}</div>
      </section>
    </> : <section className="core-intro">
      <div><span className="eyebrow">Infraestrutura</span><h1>Core</h1><p>Telemetria do ASUS e estado dos serviços.</p></div>
      {terrain}
    </section>}
    <HostPanel host={snapshot?.host} online={connection === 'online'} />
    {!overview && <>
      {unavailable && <p className="notice" role="status">Indisponível na última sondagem · {[
        ...services.filter(({reading, stale}) => severity(reading, stale) === 'down').map(({service}) => names[service]),
        ...(dnsState === 'down' ? ['Pi-hole DNS'] : []),
      ].join(', ')}</p>}
      {connection === 'online' && snapshot?.host?.disk && snapshot.host.disk.free / snapshot.host.disk.total < 0.1 &&
        <p className="notice" role="status">A partição principal tem menos de 10% de espaço livre.</p>}
      <HostHistory/>
      <RecoveryDrills/>
      <Recovery/>
      <CoreInventory/>
      <Fleet/>
      <Health/>
      <Usage/>
    </>}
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
          <span className="service-top"><span><span className="service-kind">{service === 'nextcloud' ? 'Cloud privada' : 'Base de dados do Nextcloud'}</span>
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
    {(timeline.length > 0 || (!overview && dnsUnavailable)) && <section className="panel chronology">
      <div className="section-heading"><h2>{focused === 'all' ? 'Cronologia recente' : `Leituras de ${names[focused]}`}</h2><small>UTC</small></div>
      {!overview && focused === 'all' && <p>{dnsUnavailable ? 'Eventos DNS indisponíveis.' : 'Inclui bloqueios locais nas últimas 50 consultas do Pi-hole.'}</p>}
      <div className="table-wrap" tabIndex={0} role="group" aria-label="Tabela, desliza para o lado"><table>
        <thead><tr><th>Hora</th><th>Serviço</th><th>Estado</th><th>Observação</th><th>Tempo</th></tr></thead>
        <tbody>{timeline.map(item => 'domain' in item ? <tr key={'dns-' + item.id}>
          <td>{time.format(item.time)}</td><td>Pi-hole</td><td>Bloqueado</td><td>{item.domain} · {item.status}</td><td>—</td>
        </tr> : <tr key={'probe-' + item.id}>
          <td>{time.format(item.time)}</td><td>{names[item.service]}</td>
          <td className={item.state}>{states[item.state]}</td>
          <td>{reasons[item.reason] ?? item.reason}{item.http_status !== null && ` · HTTP ${item.http_status}`}</td>
          <td>{item.duration_ms} ms</td>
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
        {selected.events.length > 1 && <p>Hipótese baseada em dependências e proximidade no tempo. Um erro genérico não exclui uma segunda causa.</p>}
        {selected.unexplained && <p role="alert">A falha persistiu depois de a causa recuperar. Investiga o serviço associado em separado.</p>}
        <p>Leituras que abriram o incidente: {selected.events.map(event => `#${event.id}`).join(', ')}.</p>
        <p>Falha confirmada em {delay(report.delays[selected.root].detectionMs)} · Recuperação confirmada em {
          delay(report.delays[selected.root].recoveryMs)
        }</p>
      </section>}
      <section className="panel chronology">
        <h2>Cronologia <small>UTC</small></h2>
        <p>{report.confirmationThreshold} leituras consecutivas · Janela de correlação de {delay(report.correlationWindowMs)}</p>
        <div className="table-wrap" tabIndex={0} role="group" aria-label="Tabela, desliza para o lado"><table>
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

const cloud = 'https://' + window.location.hostname;

function Access({view,only=false}:{view:'vault'|'link';only?:boolean}) {
  return <section className="access-view">
    <span className="eyebrow">{view === 'vault' ? 'Cloud privada' : 'Rede privada'}</span>
    <h1>{view === 'vault' ? 'Vault' : 'Link'}</h1>
    <p>{view === 'vault' ? 'Ficheiros, pastas e partilhas da tua instância Nextcloud.' : 'Acesso privado ao aegis-server através da tua rede Tailscale.'}</p>
    <div className="access-panel">
      <h2>{view === 'vault' ? 'Nextcloud' : 'Tailscale Serve'}</h2>
      <code>{new URL(cloud).hostname}</code>
      <a className="action-link" href={cloud} target="_blank" rel="noreferrer">Abrir Nextcloud ↗</a>
      <small>{view === 'vault' ? 'O Nextcloud gere as permissões de acesso aos ficheiros.' : 'O endereço está disponível aos dispositivos autorizados na tailnet.'}</small>
    </div>
    <AccessDetails view={view} only={only}/>
  </section>;
}

type Me = {name:string|null;admin:boolean;areas:string[]|null};
const visible = (id:View, me:Me) => me.admin || (id === 'live' ? me.areas!.includes('core') : id === 'link' ? me.areas!.some(a => a === 'link' || a === 'apps') : me.areas!.includes(id));

function App() {
  const [me, setMe] = useState<Me|null>();
  useEffect(() => {
    // Sem resposta, mostra só o que não depende da conta: o servidor é que decide o acesso.
    fetch('/api/eu').then(r => r.ok ? r.json() : null).then(setMe).catch(() => setMe(null));
  }, []);
  if (me === undefined) return null;
  if (me === null) return <main className="workspace-content"><p role="alert">Não foi possível confirmar a conta. Recarrega a página.</p></main>;
  return <Shell me={me}/>;
}

function Shell({me}:{me:Me}) {
  const [off, setOff] = useState<string[]>([]);
  useEffect(() => {
    const refresh = () => { fetch('/api/modulos').then(r => r.ok ? r.json() : null).then(v => { if (v) setOff(v.off); }).catch(() => {}); };
    refresh();
    window.addEventListener('aegis-modules', refresh);
    return () => window.removeEventListener('aegis-modules', refresh);
  }, []);
  // A última página visível fica sempre, para o menu nunca ficar vazio.
  const every = modules.filter(item => visible(item.id, me)), rest = every.filter(item => !off.includes(item.id)), menu = rest.length ? rest : every;
  const [view, setView] = useState<View>(menu[0].id);
  const [open, setOpen] = useState(false);
  const [compact, setCompact] = useState(false);
  const [theme, setTheme] = useState<Theme>(() => {
    const stored = localStorage.getItem('aegis-theme');
    return stored === 'porcelain' || stored === 'system' ? stored : 'obsidian';
  });
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('aegis-theme', theme);
  }, [theme]);
  useEffect(() => {
    const shortcut = (event:KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setOpen(value=>!value);
      }
    };
    window.addEventListener('keydown', shortcut);
    return ()=>window.removeEventListener('keydown', shortcut);
  }, []);
  useEffect(() => { if (!menu.some(item => item.id === view)) setView(menu[0].id); }, [off]);
  const current = modules.find(item=>item.id === view)!;
  return <div className={`shell ${compact ? 'compact' : ''} ${me.admin ? '' : 'readonly'}`}>
    <aside className="rail">
      <button className="wordmark" type="button" onClick={()=>setView(menu[0].id)} aria-label="AEGIS SOVEREIGN · Visão geral">
        <span className="brand-mark" aria-hidden="true"><i/><i/><i/></span><span><strong>AEGIS</strong>{' '}<small>SOVEREIGN</small></span>
      </button>
      <nav aria-label="Módulos Aegis">{menu.map(item=>
        <button type="button" aria-label={item.name} aria-current={view === item.id ? 'page' : undefined}
          key={item.id} title={item.name} onClick={()=>setView(item.id)}>
          <Symbol path={item.icon}/><span>{item.name}</span>
        </button>)}</nav>
      <div className="rail-bottom"><code>aegis-server</code><button type="button" className="rail-toggle"
        onClick={()=>setCompact(value=>!value)} aria-label={compact ? 'Expandir navegação' : 'Recolher navegação'}>{compact ? '»' : '«'}</button></div>
    </aside>
    <main className="workspace">
      <header className="workspace-bar"><span className="crumb">AEGIS <span>/</span> {current.name}</span>
        <div>{me.admin ? <Notices navigate={setView}/> : <span className="crumb">{me.name} · só leitura</span>}<button className="command-trigger" type="button" onClick={()=>setOpen(true)}>Pesquisar <kbd>Ctrl K</kbd></button>
          <select aria-label="Tema" value={theme} onChange={event=>setTheme(event.target.value as Theme)}>
            <option value="obsidian">Obsidian</option><option value="porcelain">Porcelain</option><option value="system">Sistema</option>
          </select><form action="/logout" method="post"><button className="command-trigger" type="submit">Sair</button></form></div>
      </header>
      <div className="workspace-content"><Page name={view}>
        {view === 'live' || view === 'core' ? <Live overview={view === 'live'} navigate={setView} allowed={menu.map(item => item.id)}/> :
          view === 'atmosphere' ? <Atmosphere/> : view === 'pihole' ? <PiHole/> : view === 'ensaios' ? <Ensaios/> : view === 'intel' ? <Intelligence/> : view === 'autonomy' ? <Autonomy/> : <Access view={view} only={view === 'link' && !me.admin && !me.areas!.includes('link')}/>}
      </Page></div>
    </main>
    <Command allowed={menu.map(item => item.id)} open={open} close={()=>setOpen(false)} navigate={setView} changeTheme={()=>setTheme(
      document.documentElement.dataset.theme === 'porcelain' || (theme === 'system' && matchMedia('(prefers-color-scheme: light)').matches)
        ? 'obsidian' : 'porcelain'
    )}/>
  </div>;
}

// Sem service worker, a aplicação funciona na mesma: só perde a página de falta de ligação.
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});

// Quando a sessão acaba, cada painel diria que não tem dados. Volta antes à página de entrada.
const request = window.fetch.bind(window);
window.fetch = async (...args) => {
  const response = await request(...args);
  if (response.status === 401 && new URL(response.url, location.href).pathname.startsWith('/api/')) location.replace('/login');
  return response;
};
createRoot(document.getElementById('root')!).render(<App />);
