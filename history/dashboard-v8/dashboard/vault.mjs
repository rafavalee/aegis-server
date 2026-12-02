import { readFile } from 'node:fs/promises';

const base = 'http://127.0.0.1:8080';
const properties = '<d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/><d:getcontentlength/><d:getlastmodified/></d:prop></d:propfind>';

export function vaultRoutes(app) {
  async function upstream(path, options) {
    const secret = await readFile('/run/secrets/nextcloud', 'utf8').catch(() => null);
    if (!secret) throw Object.assign(new Error(), {status:503, publicMessage:'Vault aguarda credencial Nextcloud.'});
    const [user, password] = secret.trimEnd().split('\n').map(line => line.trim());
    if (!user || !password || /[:/\\]/.test(user)) throw Object.assign(new Error(), {status:503, publicMessage:'Configuração do Vault inválida.'});
    const headers = { Host: 'localhost:8080', Authorization: 'Basic ' + Buffer.from(user + ':' + password).toString('base64'), ...options.headers };
    return fetch(base + path(user), { ...options, headers, signal:AbortSignal.timeout(7000), redirect:'error' });
  }
  function route(handler) {
    return async (request, response) => {
      try { await handler(request,response); }
      catch (error) { response.status(error.status ?? 502).json({error:error.publicMessage ?? 'O Nextcloud não devolveu os dados pedidos.'}); }
    };
  }
  app.get('/api/vault/ficheiros', route(async (request,response) => {
    const path = request.query.path ?? '';
    const parts = typeof path === 'string' && path.length <= 2000 ? (path ? path.split('/') : []) : null;
    if (!parts || parts.some(part => !part || part === '.' || part === '..' || /[\\\u0000-\u001f]/.test(part))) {
      return response.status(400).json({error:'Caminho inválido.'});
    }
    const directory = user => '/remote.php/dav/files/' + [user, ...parts].map(encodeURIComponent).join('/') + '/';
    const result = await upstream(directory, {method:'PROPFIND',headers:{Depth:'1','Content-Type':'application/xml'},body:properties});
    if (result.status !== 207) return response.status(502).json({error:'O Nextcloud devolveu HTTP ' + result.status + ' ao listar a pasta.'});
    return response.json({ xml: await result.text() });
  }));
  app.get('/api/vault/atividade', route(async (_request,response) => {
    const result = await upstream(() => '/ocs/v2.php/apps/activity/api/v2/activity?format=json&limit=20', {
      headers:{'OCS-APIRequest':'true', Accept:'application/json'},
    });
    if (result.status === 304) return response.json([]);
    if (!result.ok) return response.status(502).json({error:'Atividade Nextcloud indisponível (HTTP ' + result.status + ').'});
    const document = await result.json();
    if (!Array.isArray(document.ocs?.data)) return response.status(502).json({error:'Resposta do Nextcloud inesperada.'});
    return response.json(document.ocs.data.slice(0,20).map(item => ({ id:item.activity_id, time:item.datetime, subject:item.subject })));
  }));
}

