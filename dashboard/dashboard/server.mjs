import {deviceRoutes} from './device.mjs'
import { atmosphere } from './atmosphere.mjs';
import express from 'express';
import { installAuth } from './auth.mjs';
import { vaultRoutes } from './vault.mjs';
import { piDashboard } from './pihole.mjs';
import { lanDevices } from './lan.mjs';
import { readNeighbors, readRouter } from './inventory.mjs';
import { analyse, digestSummary } from './insights.mjs';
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
import { readDrills } from './drills.mjs';

const root = realpathSync(process.env.AEGIS_ENSAIOS ?? './ensaios');
const app = express();
app.disable('x-powered-by');
const auth = installAuth(app, express.urlencoded({ extended: false, limit: '2kb', parameterLimit: 2 }),
  process.env.AEGIS_ORIGIN, process.env.AEGIS_AUTH_FILE ?? '/run/secrets/aegis.hash',kind=>shield?.audit(kind));
app.use('/api', (_request, response, next) => {
  response.set('Cache-Control', 'no-store');
  next();
});

const reportDir = resolve(process.env.AEGIS_REPORT_DIR ?? resolve(process.env.AEGIS_HOST_HISTORY ?? './host.sqlite', '..'));
vaultRoutes(app);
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
  const file = (name, read) => { try { return read(JSON.parse(readFileSync('/edge/' + name, 'utf8')), now); } catch { return null; } };
  const [lan, room] = await Promise.all([lanList().catch(() => null),
    fetch('http://127.0.0.1:8123/status', { redirect: 'error', signal: AbortSignal.timeout(4500) })
      .then(async r => r.ok ? (await r.json()).state : null).catch(() => null)]);
  // O ficheiro só desaparece quando o coletor é retirado de propósito.
  return { removed: !existsSync('/edge/nexus.json'), neighbors: file('nexus.json', readNeighbors), router: file('router.json', readRouter), lan, room };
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
      accessData:()=>JSON.parse(readFileSync('/edge/access.json','utf8')),activeSessions:auth.active,network:networkSources,
      edgeData:()=>JSON.parse(readFileSync('/edge/report.json','utf8')),
      cloud:()=>JSON.parse(readFileSync('/perimeter/report.json','utf8')),
      containers:()=>JSON.parse(readFileSync('/shield/docker.json','utf8'))});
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

async function intelligence() {
  let points = null, room = null;
  try { points = history?.read('7d').points ?? null; } catch {}
  try {
    const r = await fetch('http://127.0.0.1:8123/history/7d', { redirect: 'error', signal: AbortSignal.timeout(4500) });
    if (r.ok) room = (await r.json()).rows;
  } catch {}
  const view = shield?.read();
  return analyse({ host: points, room: Array.isArray(room) ? room : null, rows: view?.rows ?? null,
    nexus: view?.nexus ?? null, now: Math.floor(Date.now()/1000) });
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
app.get('/api/intelligence', async (_request, response) => {
  response.json(await intelligence());
});

app.get('/api/servidor/inventario', (_request, response) => {
  try {
    const path = join(reportDir, 'inventory.tsv');
    const [measuredAt, ...lines] = readFileSync(path, 'utf8').trimEnd().split('\n');
    const separator = lines.indexOf('');
    const containers = (separator === -1 ? lines : lines.slice(0, separator)).filter(Boolean)
      .map(line => line.split('\t')).map(([name, image, state, status]) => ({ name, image, state, status }));
    const backups = (separator === -1 ? [] : lines.slice(separator + 1)).filter(Boolean)
      .map(line => line.split('\t')).map(([time, size, name]) => ({ time: Number(time) * 1000, size: Number(size), name }));
    return response.json({ measuredAt, containers, backups });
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
app.get('/api/servidor', (_request, response) => response.json(host));

function snapshot() {
  let live;
  try { live = readLive(databasePath); }
  catch { live = { available: false, services: [], timeline: [] }; }
  return JSON.stringify({ ...live, host });
}
server.on('upgrade', (request, socket, head) => {
  const { origin } = request.headers;
  if (stopping || request.url !== '/live' || origin !== auth.origin || !auth.sessionId(request)) {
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
    if (!auth.sessionId(socketRequests.get(connection))) { connection.close(1008); continue; }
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







