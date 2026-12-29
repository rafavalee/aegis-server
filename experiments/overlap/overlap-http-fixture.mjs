import { createServer } from 'node:http';
import { existsSync } from 'node:fs';

createServer(async (request, response) => {
  if (request.method !== 'GET' || request.url !== '/status.php') {
    response.writeHead(404).end();
    return;
  }
  if (existsSync('/data/local-http-500')) {
    response.writeHead(500, { 'Content-Type': 'text/plain' }).end('Controlled local application failure');
    return;
  }
  try {
    const upstream = await fetch('http://127.0.0.1:8081/status.php', {
      signal: AbortSignal.timeout(3000), redirect: 'error',
    });
    const body = await upstream.text();
    response.writeHead(upstream.status, { 'Content-Type': 'application/json' }).end(body);
  } catch {
    response.writeHead(502).end();
  }
}).listen(8182, '127.0.0.1');
