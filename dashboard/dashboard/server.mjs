import {deviceRoutes} from './device.mjs'
import { atmosphere } from './atmosphere.mjs';
import express from 'express';
import { installAuth } from './auth.mjs';
import { health } from './health.mjs';
import { exportConfig } from './config.mjs';
import { trail } from './trail.mjs';
import { PROFILES } from './people.mjs';
import { habits } from './traffic.mjs';
import { vaultRoutes } from './vault.mjs';
import { piDashboard } from './pihole.mjs';
import { lanDevices } from './lan.mjs';
import { readNeighbors, readRouter } from './inventory.mjs';
import { analyse, digestSummary } from './insights.mjs';
import { notices, readRecoveries } from './autonomy.mjs';
import { gaps } from './diagnose.mjs';
import { AREAS as NOTICE_AREAS, MODULES } from './settings.mjs';
import { diskGrowth, restarts, webTrends } from './trends.mjs';
import { readPosture } from './posture.mjs';
import { writeReports } from './reports.mjs';
import { printable } from './printable.mjs';
import { apps } from './portal.mjs';
import { APPS, SITES } from './site.mjs';
import { capacity, capacityAdvice } from './capacity.mjs';
import { compareReleases } from './releases.mjs';
import { agenda } from './agenda.mjs';
import { readExtensions } from './extensions.mjs';
import { meter } from './usage.mjs';
import { readFleet } from './fleet.mjs';
import { AREAS, moduleOf } from './accounts.mjs';
import { csv, growth, periods } from './periods.mjs';
import { hostSampler } from './host.mjs';
import { createHostHistory, historyWindows } from './host-history.mjs';
import { existsSync, readFileSync, readdirSync, realpathSync, writeFileSync, renameSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { networkInterfaces } from 'node:os';
import { fileURLToPath } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';
import { analisarEnsaio } from '../analisar-ensaio.mjs';
import { readLive } from './live.mjs';
import { recovery } from './recovery.mjs';
import { containerShare, dependencies } from './services.mjs';
import { readDrills } from './drills.mjs';

// As pastas só mudam na demonstração. Em produção são as montagens do container.
const EDGE = process.env.AEGIS_EDGE_DIR ?? '/edge', SHIELD = process.env.AEGIS_SHIELD_DIR ?? '/shield', PERIMETER = process.env.AEGIS_PERIMETER_DIR ?? '/perimeter';
const root = realpathSync(process.env.AEGIS_ENSAIOS ?? './ensaios');
const app = express();
app.disable('x-powered-by');
// /api/v1/x é o endereço estável de /api/x. Vem antes da autenticação para as permissões verem sempre o mesmo caminho.
app.use((request, response, next) => {
  if (/^\/api\/v1(?=\/)/i.test(request.url)) { request.url = '/api' + request.url.slice(7); response.set('X-Aegis-Api', '1'); }
  next();
});
const usage = meter();
app.use(usage.middleware);
const auth = installAuth(app, express.urlencoded({ extended: false, limit: '2kb', parameterLimit: 3 }),
  process.env.AEGIS_ORIGIN, process.env.AEGIS_AUTH_FILE ?? '/run/secrets/aegis.hash',(kind,who)=>shield?.audit(kind,who),()=>shield?.accounts()??[]);
app.use('/api', (_request, response, next) => {
  response.set('Cache-Control', 'no-store');
  next();
});
// Cada alteração aceite fica registada, com a conta. Uma escrita recusada não mudou nada.
app.use('/api', (request, response, next) => {
  if (!['GET', 'HEAD'].includes(request.method)) {
    const who = auth.who(request) ?? 'Principal', path = (request.baseUrl + request.url).split('?')[0].toLowerCase();
    response.once('finish', () => { if (response.statusCode < 300) try { shield?.trail()?.add(Date.now()/1000, who, path); } catch { console.error('Registo de alterações indisponível.'); } });
  }
  next();
});
const modulesOff = () => { try { return shield?.settings()?.read().off ?? []; } catch { return []; } };
// Uma página desligada também deixa de responder: escondê-la só no menu não chegava.
app.use('/api', (request, response, next) => modulesOff().includes(moduleOf((request.baseUrl + request.url).split('?')[0])) ? response.status(404).json({ error: 'Módulo desligado nas preferências.' }) : next());
app.get('/api/modulos', (_request, response) => response.json({ off: modulesOff() }));

const reportDir = resolve(process.env.AEGIS_REPORT_DIR ?? resolve(process.env.AEGIS_HOST_HISTORY ?? './host.sqlite', '..'));
vaultRoutes(app, auth.origin, express.json({ limit: '1kb', inflate: false }));
deviceRoutes(app,express,auth.origin);
app.get('/api/atmosphere/:period', (req,res)=>atmosphere(req,res));
app.get('/api/servidor/drills', (_request, response) => response.json(readDrills(reportDir)));
app.get('/api/servidor/recovery', (_request, response) => {
  try { response.json(recovery(reportDir)); }
  catch { response.status(503).json({error:'Recolha indisponível'}); }
});
app.get('/api/link/dispositivos', (_request, response) => {
  try {
    const path = join(reportDir, 'link.json');
    const { measuredAt, status } = JSON.parse(readFileSync(path, 'utf8'));
    const device = item => ({
      name: item?.HostName ?? '—', address: item?.TailscaleIPs?.[0] ?? '—',
      online: typeof item?.Online === 'boolean' ? item.Online : null,
    });
    return response.json({ measuredAt, state: status.BackendState,
      self: status.Self ? device(status.Self) : null,
      peers: Object.values(status.Peer ?? {}).map(device) });
  } catch { return response.json(null); }
});
const piData = piDashboard();
const lanList = async () => lanDevices(await piData.network(), Math.floor(Date.now()/1000),
  Object.values(networkInterfaces()).flat().map(a => a.address));
app.get('/api/nexus/rede', async (_request, response) => {
  const devices = await lanList();
  if (!devices) return response.status(503).json({ error: 'Rede indisponível.' });
  return response.json({ devices });
});
// Cada fonte falha sozinha: a ausência de uma não impede as restantes.
async function networkSources() {
  const now = Math.floor(Date.now()/1000);
  const file = (name, read) => { try { return read(JSON.parse(readFileSync(EDGE + '/' + name, 'utf8')), now); } catch { return null; } };
  const [lan, room] = await Promise.all([lanList().catch(() => null),
    fetch('http://127.0.0.1:8123/status', { redirect: 'error', signal: AbortSignal.timeout(4500) })
      .then(async r => r.ok ? (await r.json()).state : null).catch(() => null)]);
  // O ficheiro só desaparece quando o coletor é retirado de propósito.
  return { removed: !existsSync(EDGE + '/nexus.json'), neighbors: file('nexus.json', readNeighbors), router: file('router.json', readRouter), lan, room };
}
app.get('/api/nexus/inventario', (_request, response) => {
  const view = shield?.inventory();
  // Sem o coletor instalado, a interface mantém a lista do Pi-hole.
  if (!view?.sources.some(s => s.source === 'vizinhos' && s.ok)) return response.status(503).json({ error: 'Coletor Nexus por instalar.' });
  return response.json(view);
});
app.post('/api/nexus/dispositivos/:id', (req, res, next) => {
  if (req.headers.origin !== auth.origin || req.headers['x-aegis-action'] !== 'nexus') return res.sendStatus(403);
  if (!req.is('application/json')) return res.sendStatus(415);
  next();
}, (req, res) => {
  express.json({ limit: '1kb', inflate: false })(req, res, error => {
    if (error) return res.sendStatus(400);
    try {
      const status = /^\d{1,9}$/.test(req.params.id) ? shield?.classify(Number(req.params.id), req.body) ?? 503 : 404;
      return status === 200 ? res.json(shield.inventory()) : res.sendStatus(status);
    } catch { return res.sendStatus(503); }
  });
});
let shield;
if(process.env.AEGIS_SHIELD_DB){
  try{
    const {startShield}=await import('./shield-store.mjs');
    shield=startShield({file:process.env.AEGIS_SHIELD_DB,dns:piData.filterState,backup:()=>recovery(reportDir),
      accessData:()=>JSON.parse(readFileSync(EDGE+'/access.json','utf8')),activeSessions:auth.active,network:networkSources,
      edgeData:()=>JSON.parse(readFileSync(EDGE+'/report.json','utf8')),
      cloud:()=>JSON.parse(readFileSync(PERIMETER+'/report.json','utf8')),
      containers:()=>JSON.parse(readFileSync(SHIELD+'/docker.json','utf8'))});
  }catch{console.error('Shield: armazenamento indisponivel.');}
}
app.get('/api/shield/incidents',(_request,response)=>{
  const view=shield?.read();
  if(!view)return response.status(503).json({error:'Shield unavailable'});
  return response.json(view);
});
app.post('/api/shield/incidents/:uid/actions',(req,res,next)=>{
  if(req.headers.origin!==auth.origin || req.headers['x-aegis-action']!=='shield')return res.sendStatus(403);
  if(!req.is('application/json'))return res.sendStatus(415);
  next();
},(req,res)=>{
  express.json({limit:'4kb',inflate:false})(req,res,error=>{
    if(error)return res.sendStatus(400);
    try{
      const status=shield?.change(req.params.uid,req.body)??503;
      if(status!==200)return res.sendStatus(status);
      return res.json(shield.read());
    }catch{return res.sendStatus(503);}
  });
});
const posture = () => readPosture(JSON.parse(readFileSync(SHIELD + '/posture.json', 'utf8')), Date.now()/1000);
app.get('/api/shield/extensoes', (_request, response) => response.json(readExtensions(SHIELD + '/extensoes', Date.now()/1000)));
app.get('/api/shield/servidor', (_request, response) => {
  try { return response.json(posture()); }
  catch { return response.status(503).json({ error: 'Estado do servidor indisponível.' }); }
});
app.get('/api/pihole', async (_request, response) => {
  const value = await piData();
  response.status(value.error ? 503 : 200).json(value);
});

const dnsBlockStates = new Set(['GRAVITY', 'REGEX', 'DENYLIST', 'GRAVITY_CNAME', 'REGEX_CNAME', 'DENYLIST_CNAME']);
app.get('/api/pihole/eventos', async (_request, response) => {
  const value = await piData();
  const queries = value.data?.log?.queries;
  if (!Array.isArray(queries)) return response.status(503).json({ error: 'Eventos DNS indisponíveis.' });
  const events = queries.filter(row => dnsBlockStates.has(row.status) && Number.isFinite(row.time) && typeof row.domain === 'string')
    .map(row => ({ id: row.id, time: row.time * 1000, domain: row.domain, status: row.status }));
  return response.json(events);
});
function available() {
  return readdirSync(root, { withFileTypes: true })
    .filter(entry => entry.isDirectory() && /^(mariadb|independentes)-[\w-]+$/.test(entry.name))
    .filter(entry => {
      const directory = join(root, entry.name);
      return ['observations.sqlite', 'actions.tsv'].every(name => {
        try { return realpathSync(join(directory, name)) === join(directory, name); }
        catch { return false; }
      });
    })
    .map(entry => entry.name).sort().reverse();
}

app.get('/api/ensaios', (_request, response) => response.json(available()));
app.get('/api/ensaios/:id', (request, response) => {
  const { id } = request.params;
  if (!available().includes(id)) return response.status(404).json({ error: 'Ensaio indisponível.' });
  try {
    response.json(analisarEnsaio(resolve(root, id)));
  } catch {
    response.status(422).json({ error: 'O ensaio está incompleto ou os dados não puderam ser lidos.' });
  }
});
app.use(express.static(fileURLToPath(new URL('./dist/', import.meta.url))));
// Nunca devolver caminhos ou stack traces, mesmo antes da autenticação.
app.use((error, _request, response, next) => {
  if (response.headersSent) return next(error);
  return response.sendStatus(error.status >= 400 && error.status < 500 ? error.status : 500);
});

const server = app.listen(Number(process.env.AEGIS_PORT ?? 8090), process.env.AEGIS_BIND ?? '127.0.0.1');
// O Node corta um pedido ao fim de cinco minutos. Um ficheiro grande por Wi-Fi pode demorar mais.
server.requestTimeout = 3600000;
const sockets = new WebSocketServer({ noServer: true, maxPayload: 1024 });
const socketRequests = new WeakMap();
const databasePath = process.env.AEGIS_OBSERVATIONS ?? './observations.sqlite';

let history;
if (process.env.AEGIS_HOST_HISTORY) {
  try { history = createHostHistory(process.env.AEGIS_HOST_HISTORY); }
  catch { console.error('Não foi possível abrir a base de histórico do ASUS.'); }
}
app.get('/api/servidor/historico', (request, response) => {
  const range = request.query.range ?? '1h';
  if (typeof range !== 'string' || !Object.hasOwn(historyWindows, range)) {
    return response.status(400).json({ error: 'Intervalo inválido.' });
  }
  try {
    if (history) return response.json(history.read(range));
  } catch {
    // Live telemetry remains available independently of the historical store.
  }
  return response.status(503).json({ error: 'Histórico do ASUS indisponível.' });
});

const bootTime = () => host?.uptimeSeconds ? Math.floor(Date.parse(host.measuredAt)/1000) - host.uptimeSeconds : null;
async function intelligence() {
  let points = null, recent = null, room = null, episodes, changes = [];
  try { points = history?.read('7d').points ?? null; recent = history?.read('24h').points ?? null; } catch {}
  try { const diary = shield?.diary(); episodes = diary?.episodes(); changes = diary?.changes() ?? []; } catch {}
  try {
    const r = await fetch('http://127.0.0.1:8123/history/7d', { redirect: 'error', signal: AbortSignal.timeout(4500) });
    if (r.ok) room = (await r.json()).rows;
  } catch {}
  const view = shield?.read(), now = Math.floor(Date.now()/1000);
  let server = null, windows = [], advice = [];
  try { server = posture(); } catch {}
  try { advice = capacityAdvice(capacityView()); } catch {}
  try { windows = shield?.settings()?.windows() ?? []; } catch {}
  const extra = [...webTrends(view?.edge), ...restarts(server), ...diskGrowth(growth(longHistory(), now)), ...advice];
  return analyse({ windows, extra, recent, episodes, changes, boot: bootTime(), host: points, room: Array.isArray(room) ? room : null, rows: view?.rows ?? null,
    nexus: view?.nexus ?? null, now });
}
// Só a produção escreve o resumo que o relatório diário do Telegram lê.
const newDevices = view => view?.sources.some(s => s.source === 'vizinhos' && s.fresh) ? view.devices : null;
async function writeSummary() {
  try {
    writeFileSync('/history/report.json.tmp', JSON.stringify(digestSummary(await intelligence(),
      newDevices(shield?.inventory()) ?? await lanList().catch(() => null))), { mode: 0o600 });
    renameSync('/history/report.json.tmp', '/history/report.json');
  } catch { console.error('Intelligence: resumo indisponível.'); }
}
if (process.env.AEGIS_PORT === '8110') {
  setTimeout(writeSummary, 60000).unref();
  setInterval(writeSummary, 300000).unref();
}
// Autonomia em simulação: avalia as regras e regista o que faria. O dashboard não tem meios para executar.
function simulate() {
  try {
    const view = shield?.read(), autonomy = shield?.autonomy(), docker = view?.docker?.current;
    if (!view || !autonomy) return;
    let stops = [];
    try { stops = gaps(history?.read('24h').points); } catch {}
    const settings = shield.settings(), moment = Math.floor(Date.now()/1000);
    autonomy.run({ suspended: (settings?.read().suspended ?? false) || modulesOff().includes('autonomy'), maintenance: settings?.current(moment) ?? null, rows: view.rows, containers: docker?.items.map(c => c.name) ?? null, at: docker?.at ?? 0,
      changes: shield.diary()?.changes() ?? [], boot: bootTime(), stops, now: Math.floor(Date.now()/1000) });
  } catch { console.error('Autonomy: avaliação não concluída.'); }
}
setTimeout(simulate, 20000).unref();
setInterval(simulate, 30000).unref();
const guarded = name => [(req, res, next) => {
  if (req.headers.origin !== auth.origin || req.headers['x-aegis-action'] !== name) return res.sendStatus(403);
  if (!req.is('application/json')) return res.sendStatus(415);
  next();
}, express.json({ limit: '1kb', inflate: false })];
const autonomyView = () => shield.autonomy().view(Date.now()/1000, readRecoveries(SHIELD + '/recuperacoes.json'));
app.get('/api/autonomy', (_request, response) => {
  try { return response.json(autonomyView()); } catch { return response.status(503).json({ error: 'Autonomia indisponível.' }); }
});
app.post('/api/autonomy/regras/:id', ...guarded('autonomy'), (request, response) => {
  try {
    const status = shield.autonomy().change(request.params.id, request.body);
    if (status !== 200) return response.sendStatus(status);
    simulate();
    return response.json(autonomyView());
  } catch { return response.sendStatus(503); }
});
app.get('/api/autonomy/agenda', (_request, response) => {
  const now = Math.floor(Date.now()/1000), soft = read => { try { return read(); } catch { return null; } };
  const copy = soft(() => recovery(reportDir)), settings = shield?.settings();
  return response.json({ at: now, tasks: agenda({ posture: soft(posture), drills: readDrills(reportDir), backup: copy?.pc ? { at: copy.pc } : null, now }),
    windows: soft(() => settings.windows().filter(w => w.finish > now).reverse()) ?? [],
    releases: soft(() => compareReleases({ changes: shield.diary().changes(), hours: longHistory(), episodes: shield.diary().episodes(), windows: settings?.windows() ?? [], now })) ?? [] });
});
const portal = (request) => {
  const viewer = request && auth.account(request), only = viewer ? shield.people()?.appsOf(viewer.name) ?? null : null;
  const now = Date.now()/1000, diary = shield.diary();
  return { revision: shield.portal().read().revision, apps: apps({ only, view: shield.read(), choice: shield.portal().read(), episodes: diary?.episodes(), since: diary?.since() ?? null, now }) };
};
app.get('/api/portal', (request, response) => {
  try { return response.json({ ...portal(request), fixed: Boolean(auth.account(request)) }); } catch { return response.status(503).json({ error: 'Portal indisponível.' }); }
});
app.post('/api/portal', ...guarded('portal'), (request, response) => {
  try {
    const status = shield.portal().change(request.body);
    return status === 200 ? response.json(portal()) : response.sendStatus(status);
  } catch { return response.sendStatus(503); }
});
// Só a conta principal chega a estas três: não pertencem a nenhuma área.
const people = () => ({ accounts: shield.people().list(), areas: Object.keys(AREAS), profiles: PROFILES, apps: APPS.map(a => ({ id: a.id, name: a.name })), code: auth.needsCode() });
app.get('/api/contas', (_request, response) => {
  try { return response.json(people()); } catch { return response.status(503).json({ error: 'Contas indisponíveis.' }); }
});
app.post('/api/contas', ...guarded('contas'), async (request, response) => {
  try {
    const { confirm, code, ...change } = request.body ?? {};
    if (!await auth.confirm({ password: confirm, code })) return response.status(403).json({ error: 'A tua palavra-passe ou o código não estão certos. Cada código só serve uma vez.' });
    const [status, error] = await shield.people().change(change);
    return status === 200 ? response.json(people()) : response.status(status).json({ error });
  } catch { return response.status(503).json({ error: 'Não foi possível guardar.' }); }
});
app.get('/api/alteracoes', (_request, response) => {
  try {
    const releases = shield.diary()?.changes().filter(c => /^aegis-release-/.test(c.name)).map(c => c.at) ?? [];
    return response.json(trail({ changes: shield.trail().rows(), recoveries: readRecoveries(SHIELD + '/recuperacoes.json'), decisions: shield.autonomy()?.log().slice(0, 50) ?? [],
      // A troca de versão são duas mudanças, a saída e a entrada.
      releases: releases.filter((at, i) => !releases.some((x, j) => j < i && at - x < 300)) }));
  } catch { return response.status(503).json({ error: 'Registo indisponível.' }); }
});
app.get('/api/configuracao', (_request, response) => {
  try { return response.attachment('aegis-configuracao.json').json(exportConfig(shield)); } catch { return response.status(503).json({ error: 'Configuração indisponível.' }); }
});
app.post('/api/configuracao', (req, res, next) => {
  if (req.headers.origin !== auth.origin || req.headers['x-aegis-action'] !== 'configuracao') return res.sendStatus(403);
  if (!req.is('application/json')) return res.sendStatus(415);
  next();
}, express.json({ limit: '32kb', inflate: false }), (request, response) => {
  const status = shield?.configure(request.body) ?? 503;
  if (status !== 200) return response.status(status).json({ error: 'O ficheiro não é uma configuração válida desta versão. Nada mudou.' });
  simulate();
  return response.sendStatus(200);
});
app.get('/api/servidor/saude', (_request, response) => {
  const now = Date.now()/1000, view = shield?.read();
  return response.json(health({ shield: SHIELD, edge: EDGE, perimeter: PERIMETER, reports: reportDir }, now, { host: host ? Date.parse(host.measuredAt)/1000 : null, shield: view?.at ?? null,
    databases: usage.read([process.env.AEGIS_SHIELD_DB, process.env.AEGIS_HOST_HISTORY]).databases }));
});
const preferences = () => {
  const s = shield.settings(), now = Date.now()/1000;
  const services = Object.fromEntries([...SITES.map((name, i) => ['site:' + i, name]), ...(shield.read()?.docker?.current?.items ?? []).map(c => ['container:' + c.name, c.name])]);
  const value = s.read();
  return { ...value, silent: value.services, services, modules: MODULES, areas: NOTICE_AREAS, maintenance: s.current(now), planned: s.windows().filter(w => w.start > now).reverse(), windows: s.windows().filter(w => w.finish <= now).slice(0, 10), deliveries: s.deliveries() };
};
app.get('/api/avisos/preferencias', (_request, response) => {
  try { return response.json(preferences()); } catch { return response.status(503).json({ error: 'Preferências indisponíveis.' }); }
});
app.post('/api/avisos/preferencias', ...guarded('avisos'), (request, response) => {
  try {
    const status = shield.settings().change(request.body);
    if (status !== 200) return response.sendStatus(status);
    simulate();
    return response.json(preferences());
  } catch { return response.sendStatus(503); }
});
app.post('/api/avisos/manutencao', ...guarded('avisos'), (request, response) => {
  try {
    const status = shield.settings().maintain(request.body, Date.now()/1000);
    if (status !== 200) return response.sendStatus(status);
    simulate();
    return response.json(preferences());
  } catch { return response.sendStatus(503); }
});
app.get('/api/avisos', (_request, response) => {
  try {
    const now = Math.floor(Date.now()/1000), diary = shield.diary(), autonomy = shield.autonomy();
    return response.json({ now, seen: autonomy.seen(), items: notices({ episodes: diary?.episodes(), log: autonomy.log(), recoveries: readRecoveries(SHIELD + '/recuperacoes.json'),
      inventory: shield.inventory(), reports: diary?.reports(), now }) });
  } catch { return response.status(503).json({ error: 'Avisos indisponíveis.' }); }
});
app.post('/api/avisos/vistos', ...guarded('avisos'), (request, response) => {
  try { return response.sendStatus(shield.autonomy().see(request.body?.at, Date.now()/1000) ? 204 : 400); } catch { return response.sendStatus(503); }
});
// Relatórios guardados no servidor. Uma verificação leve de cinco em cinco minutos.
async function keepReports() {
  try {
    const diary = shield?.diary();
    if (diary && shield.read()) writeReports(diary, await intelligence(), Math.floor(Date.now()/1000), { hours: longHistory() });
  } catch { console.error('Intelligence: relatório não guardado.'); }
}
setTimeout(keepReports, 90000).unref();
setInterval(keepReports, 300000).unref();
app.get('/api/intelligence/relatorios', (_request, response) => {
  try { return response.json(shield.diary().reports()); } catch { return response.status(503).json({ error: 'Relatórios indisponíveis.' }); }
});
app.get('/api/intelligence/relatorios/:kind/:day', (request, response) => {
  const { kind, day } = request.params;
  if (!['diario', 'semanal', 'mensal'].includes(kind) || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return response.sendStatus(404);
  try {
    const body = shield.diary().report(kind, day);
    if (!body) return response.sendStatus(404);
    if (request.query.ver === '1') return response.type('html').send(printable(body));
    return response.type('text/markdown').attachment('aegis-' + kind + '-' + day + '.md').send(body);
  } catch { return response.sendStatus(503); }
});
// A última leitura de cada dia fica guardada um ano. O coletor só publica o estado atual.
function keepSizes() {
  try { shield?.capacity()?.record(posture()); } catch { /* Sem relatório, este dia fica em branco. */ }
}
setTimeout(keepSizes, 30000).unref();
setInterval(keepSizes, 600000).unref();
// Um inventário Docker por minuto diz que containers estavam a correr.
const inventoryNow = () => JSON.parse(readFileSync(SHIELD + '/docker.json', 'utf8'));
function keepServices() {
  try { shield?.traffic()?.record(shield.read()?.edge, Date.now()/1000); } catch { /* Sem relatório dos sites, estas horas ficam em branco. */ }
  try { shield?.services()?.record(inventoryNow()); } catch { /* Sem inventário, este minuto não conta. */ }
}
setTimeout(keepServices, 15000).unref();
setInterval(keepServices, 60000).unref();
app.get('/api/intelligence/servicos', (_request, response) => {
  const view = shield?.read(), store = shield?.services(), now = Date.now()/1000;
  if (!view || !store) return response.status(503).json({ error: 'Serviços indisponíveis.' });
  let docker = null;
  try { docker = inventoryNow(); } catch {}
  const rows = store.rows();
  return response.json({ dependencies: dependencies({ running: docker?.items.map(c => c.name) ?? null, rows: view.rows, fresh: Boolean(docker) && now - docker.at < 300 }),
    containers: [7, 30, 90].map(days => ({ days, services: containerShare(rows, now, days) })) });
});
app.get('/api/intelligence/trafego', (_request, response) => {
  try { return response.json(habits(shield.traffic().rows(), Date.now()/1000)); } catch { return response.status(503).json({ error: 'Tráfego indisponível.' }); }
});
const capacityView = () => {
  const store = shield?.capacity();
  let server = null;
  try { server = posture(); } catch {}
  return capacity({ hours: longHistory(), sizes: store?.sizes() ?? [], disks: store?.disks() ?? [], posture: server, now: Math.floor(Date.now()/1000) });
};
app.get('/api/intelligence/capacidade', (_request, response) => {
  try { return response.json(capacityView()); } catch { return response.status(503).json({ error: 'Capacidade indisponível.' }); }
});
const longHistory = () => { try { return history?.hours(200) ?? []; } catch { return []; } };
app.get('/api/intelligence/periodos', (_request, response) => {
  try {
    const diary = shield?.diary();
    return response.json(periods({ hours: longHistory(), episodes: diary?.episodes(), since: diary?.since() ?? null, now: Math.floor(Date.now()/1000) }));
  } catch { return response.status(503).json({ error: 'Períodos indisponíveis.' }); }
});
app.get('/api/intelligence/metricas.csv', (_request, response) => {
  const rows = longHistory();
  if (!rows.length) return response.status(503).json({ error: 'Ainda sem horas fechadas.' });
  return response.type('text/csv').attachment('aegis-metricas.csv').send(csv(rows));
});
app.get('/api/intelligence', async (_request, response) => {
  response.json(await intelligence());
});

app.get('/api/servidor/inventario', (_request, response) => {
  try {
    const docker = inventoryNow(), now = Date.now()/1000;
    if (!(now - docker.at < 600)) return response.json(null);
    let details = [];
    try { details = posture().containers; } catch { /* Sem relatório do servidor, ficam só os nomes. */ }
    const by = new Map(details.map(c => [c.name, c]));
    return response.json({ measuredAt: docker.at, containers: docker.items.map(({ name }) => ({ name, version: by.get(name)?.version ?? null, days: by.get(name)?.days ?? null, restarts: by.get(name)?.restarts ?? null })) });
  } catch {
    return response.json(null);
  }
});

let stopping = false;
let hostTimer;
let host = null;
const sample = hostSampler('/aegis-host', process.env.AEGIS_PIHOLE);
async function refreshHost() {
  try { host = await sample(); }
  catch { host = null; }
  if (stopping) return;
  if (host && history) {
    try { history.record(host); }
    catch { console.error('Não foi possível gravar a leitura do ASUS.'); }
  }
  hostTimer = setTimeout(refreshHost, 15000).unref();
}
refreshHost();
app.get('/api/servidor/frota', (_request, response) => {
  const file = SHIELD + '/frota.json';
  if (!existsSync(file)) return response.json({ at: 0, stale: false, machines: [] });
  try { return response.json(readFleet(JSON.parse(readFileSync(file, 'utf8')), Date.now()/1000)); }
  catch { return response.status(503).json({ error: 'Estado das máquinas indisponível.' }); }
});
app.get('/api/servidor/dashboard', (_request, response) => response.json(usage.read([process.env.AEGIS_SHIELD_DB, process.env.AEGIS_HOST_HISTORY])));
app.get('/api/servidor', (_request, response) => response.json(host));

function snapshot() {
  let live;
  try { live = readLive(databasePath); }
  catch { live = { available: false, services: [], timeline: [] }; }
  return JSON.stringify({ ...live, host });
}
server.on('upgrade', (request, socket, head) => {
  const { origin } = request.headers;
  if (stopping || request.url !== '/live' || origin !== auth.origin || !auth.sessionId(request) || !auth.may(request, 'core')) {
    socket.destroy();
    return;
  }
  sockets.handleUpgrade(request, socket, head, connection => {
    socketRequests.set(connection, request);
    connection.on('error', () => connection.terminate());
    connection.send(snapshot());
  });
});

let previous;
const liveTimer = setInterval(() => {
  if (!sockets.clients.size) return;
  const current = snapshot();
  const changed = current !== previous;
  previous = current;
  for (const connection of sockets.clients) {
    if (!auth.may(socketRequests.get(connection), 'core')) { connection.close(1008); continue; }
    if (changed && connection.readyState === WebSocket.OPEN && !connection.bufferedAmount) connection.send(current);
  }
}, 2000).unref();

function shutdown() {
  if (stopping) return;
  stopping = true;
  clearTimeout(hostTimer);
  clearInterval(liveTimer);
  const deadline = setTimeout(() => process.exit(1), 12000);
  const drain = setTimeout(() => {
    for (const client of sockets.clients) client.terminate();
    server.closeAllConnections();
  }, 4000);
  server.close(error => {
    clearTimeout(drain);
    clearTimeout(deadline);
    let status = error ? 1 : 0;
    for (const resource of [shield, history]) {
      try { resource?.close(); } catch { status = 1; }
    }
    process.exit(status);
  });
  for (const client of sockets.clients) client.close(1001, 'Server shutdown');
  sockets.close();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);







