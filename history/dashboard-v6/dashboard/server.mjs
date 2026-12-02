import express from 'express';
import { piDashboard } from './pihole.mjs';
import { hostSampler } from './host.mjs';
import { readdirSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';
import { analisarEnsaio } from '../analisar-ensaio.mjs';
import { readLive } from './live.mjs';

const root = realpathSync(process.env.AEGIS_ENSAIOS ?? './ensaios');
const app = express();
app.disable('x-powered-by');
app.use('/api', (_request, response, next) => {
  response.set('Cache-Control', 'no-store');
  next();
});

const piData = piDashboard();
app.get('/api/pihole', async (_request, response) => {
  const value = await piData();
  response.status(value.error ? 503 : 200).json(value);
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

const server = app.listen(Number(process.env.AEGIS_PORT ?? 8090), process.env.AEGIS_BIND ?? '127.0.0.1');
const sockets = new WebSocketServer({ noServer: true, maxPayload: 1024 });
const databasePath = process.env.AEGIS_OBSERVATIONS ?? './observations.sqlite';

let host = null;
const sample = hostSampler('/aegis-host', process.env.AEGIS_PIHOLE);
async function refreshHost() {
  try { host = await sample(); }
  catch { host = null; }
  setTimeout(refreshHost, 15000).unref();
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
  const { host, origin } = request.headers;
  if (request.url !== '/live' || ![`http://${host}`, `https://${host}`].includes(origin)) {
    socket.destroy();
    return;
  }
  sockets.handleUpgrade(request, socket, head, connection => {
    connection.on('error', () => connection.terminate());
    connection.send(snapshot());
  });
});

let previous;
setInterval(() => {
  if (!sockets.clients.size) return;
  const current = snapshot();
  if (current === previous) return;
  previous = current;
  for (const connection of sockets.clients) {
    if (connection.readyState === WebSocket.OPEN && !connection.bufferedAmount) connection.send(current);
  }
}, 2000).unref();


