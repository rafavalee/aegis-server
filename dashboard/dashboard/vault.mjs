import { readFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const base = 'http://127.0.0.1:8080';
const fields = '<d:resourcetype/><d:getcontentlength/><d:getlastmodified/><oc:fileid/>', space = 'xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns"';
const properties = `<d:propfind ${space}><d:prop>${fields}</d:prop></d:propfind>`;
const IMAGES = { png:'image/png', jpg:'image/jpeg', jpeg:'image/jpeg', gif:'image/gif', webp:'image/webp', avif:'image/avif' }, TEXTS = new Set(['txt','md','csv','log','json','yml','yaml','ini','conf']);
// Sem sandbox, porque o leitor de PDF do browser não abre dentro dela. Continua sem scripts, sem rede e só dentro do próprio dashboard.
const PDF_POLICY = "default-src 'none'; object-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'self'";
const IMAGE_MAX = 25 * 1024 ** 2, TEXT_MAX = 512 * 1024;

// Um caminho dentro da conta, já separado, ou null. A raiz só serve para listar.
export function segments(path) {
  if (typeof path !== 'string' || path.length > 2000) return null;
  const parts = path ? path.split('/') : [];
  return parts.some(p => !p || p === '.' || p === '..' || /[\\\u0000-\u001f]/.test(p)) ? null : parts;
}
const xml = s => s.replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
// Os caracteres % e _ são curingas na pesquisa do Nextcloud. Escritos pela pessoa, valem o que são.
export function searchBody(user, words) {
  const like = w => `<d:like><d:prop><d:displayname/></d:prop><d:literal>%${xml(w.replace(/[\\%_]/g, '\\$&'))}%</d:literal></d:like>`;
  const where = words.length > 1 ? '<d:and>' + words.map(like).join('') + '</d:and>' : like(words[0]);
  return `<?xml version="1.0"?><d:searchrequest ${space}><d:basicsearch><d:select><d:prop>${fields}</d:prop></d:select><d:from><d:scope><d:href>/files/${xml(encodeURIComponent(user))}</d:href><d:depth>infinity</d:depth></d:scope></d:from><d:where>${where}</d:where><d:orderby/><d:limit><d:nresults>50</d:nresults></d:limit></d:basicsearch></d:searchrequest>`;
}

const UPLOAD_MAX = 2 * 1024 ** 3;
// O leitor de JSON vem de fora: os testes do servidor importam este ficheiro sem pacotes instalados.
export function vaultRoutes(app, origin, body) {
  async function upstream(path, options) {
    const secret = await readFile((process.env.AEGIS_SECRETS_DIR ?? '/run/secrets') + '/nextcloud', 'utf8').catch(() => null);
    if (!secret) throw Object.assign(new Error(), {status:503, publicMessage:'Vault aguarda credencial Nextcloud.'});
    const [user, password] = secret.trimEnd().split('\n').map(line => line.trim());
    if (!user || !password || /[:/\\]/.test(user)) throw Object.assign(new Error(), {status:503, publicMessage:'Configuração do Vault inválida.'});
    const headers = { Host: 'localhost:8080', Authorization: 'Basic ' + Buffer.from(user + ':' + password).toString('base64'), ...options.headers };
    const target = path(user), body = typeof options.body === 'function' ? options.body(user) : options.body;
    return fetch(base + target, { ...options, body, headers, signal:options.signal ?? AbortSignal.timeout(7000), redirect:'error' });
  }
  function route(handler) {
    return async (request, response) => {
      try { await handler(request,response); }
      catch (error) { if (response.headersSent) return response.destroy(); response.status(error.status ?? 502).json({error:error.publicMessage ?? 'O Nextcloud não devolveu os dados pedidos.'}); }
    };
  }
  app.get('/api/vault/ficheiros', route(async (request,response) => {
    const parts = segments(request.query.path ?? '');
    if (!parts) return response.status(400).json({error:'Caminho inválido.'});
    const directory = user => '/remote.php/dav/files/' + [user, ...parts].map(encodeURIComponent).join('/') + '/';
    const result = await upstream(directory, {method:'PROPFIND',headers:{Depth:'1','Content-Type':'application/xml'},body:properties});
    if (result.status !== 207) return response.status(502).json({error:'O Nextcloud devolveu HTTP ' + result.status + ' ao listar a pasta.'});
    return response.json({ xml: await result.text() });
  }));
  app.get('/api/vault/pesquisa', route(async (request, response) => {
    const words = typeof request.query.q === 'string' && request.query.q.length <= 100 && !/[\u0000-\u001f]/.test(request.query.q) ? request.query.q.trim().split(/\s+/).filter(Boolean).slice(0, 5) : [];
    if (words.join('').length < 2) return response.status(400).json({ error: 'Escreve pelo menos duas letras.' });
    const result = await upstream(() => '/remote.php/dav/', { method: 'SEARCH', headers: { 'Content-Type': 'text/xml' }, body: user => searchBody(user, words) });
    if (result.status !== 207) return response.status(502).json({ error: 'O Nextcloud devolveu HTTP ' + result.status + ' à pesquisa.' });
    return response.json({ xml: await result.text() });
  }));
  app.get('/api/vault/versoes/:id', route(async (request, response) => {
    if (!/^\d{1,15}$/.test(request.params.id)) return response.status(400).json({ error: 'Ficheiro inválido.' });
    const result = await upstream(user => `/remote.php/dav/versions/${encodeURIComponent(user)}/versions/${request.params.id}`, { method: 'PROPFIND', headers: { Depth: '1', 'Content-Type': 'application/xml' }, body: properties });
    if (result.status === 404) return response.json([]);
    if (result.status !== 207) return response.status(502).json({ error: 'O Nextcloud devolveu HTTP ' + result.status + ' às versões.' });
    return response.json(versions(await result.text()));
  }));
  // Um ficheiro de cada vez passa pelo dashboard sem ficar guardado. Nada do que vem do Nextcloud corre como página.
  let open = 0;
  app.get('/api/vault/ficheiro', route(async (request, response) => {
    const { path = '', ver, id, versao } = request.query, parts = segments(path);
    const old = id !== undefined || versao !== undefined;
    if (!parts?.length || (ver !== undefined && ver !== '1') || (old && !(/^\d{1,15}$/.test(id) && /^\d{1,12}$/.test(versao)))) return response.status(400).json({ error: 'Caminho inválido.' });
    const name = parts.at(-1), end = name.includes('.') ? name.split('.').at(-1).toLowerCase() : '', image = IMAGES[end], preview = ver === '1', pdf = preview && end === 'pdf';
    if (preview && !image && !pdf && !TEXTS.has(end)) return response.status(415).json({ error: 'Este tipo de ficheiro não tem pré-visualização.' });
    if (open >= 6) return response.status(429).json({ error: 'Há outras transferências em curso. Tenta daqui a pouco.' });
    open++;
    const abort = new AbortController(), wait = setTimeout(() => abort.abort(), 15000);
    response.once('close', () => abort.abort());
    try {
      const result = await upstream(user => old ? `/remote.php/dav/versions/${encodeURIComponent(user)}/versions/${id}/${versao}` : '/remote.php/dav/files/' + [user, ...parts].map(encodeURIComponent).join('/'), { signal: abort.signal, headers: { 'Accept-Encoding': 'identity' } });
      clearTimeout(wait);
      const length = result.headers.get('content-length');
      if (!result.ok || !result.body) { await result.body?.cancel(); return response.status(result.status === 404 ? 404 : 502).json({ error: result.status === 404 ? 'O ficheiro já não existe.' : 'O Nextcloud devolveu HTTP ' + result.status + '.' }); }
      if (preview && !(/^\d+$/.test(length ?? '') && Number(length) <= (image || pdf ? IMAGE_MAX : TEXT_MAX))) { await result.body.cancel(); return response.status(413).json({ error: 'Grande demais para pré-visualizar. Descarrega o ficheiro.' }); }
      response.set('Content-Security-Policy', pdf ? PDF_POLICY : "default-src 'none'; sandbox");
      if (pdf) response.set('X-Frame-Options', 'SAMEORIGIN').set('Content-Disposition', 'inline').type('application/pdf');
      else if (preview) response.type(image ?? 'text/plain');
      else response.attachment(name).type('application/octet-stream');
      if (/^\d+$/.test(length ?? '')) response.set('Content-Length', length);
      await pipeline(Readable.fromWeb(result.body), response);
    } finally { clearTimeout(wait); open--; }
  }));
  // A única escrita do Vault: um ficheiro novo numa pasta que já existe. Nunca substitui, move nem apaga.
  app.put('/api/vault/ficheiro', route(async (request, response) => {
    if (request.headers.origin !== origin || request.headers['x-aegis-action'] !== 'vault') return response.sendStatus(403);
    if (!request.is('application/octet-stream')) return response.sendStatus(415);
    const parts = segments(request.query.path), length = request.headers['content-length'];
    if (!parts?.length || Buffer.byteLength(parts.at(-1)) > 250 || /^\.|[<>:"|?*]|[. ]$/.test(parts.at(-1))) return response.status(400).json({ error: 'Nome de ficheiro inválido.' });
    if (!/^\d{1,12}$/.test(length ?? '')) return response.sendStatus(411);
    if (Number(length) > UPLOAD_MAX) return response.status(413).json({ error: 'O limite aqui é de 2 GiB. Usa o Nextcloud.' });
    if (open >= 6) return response.status(429).json({ error: 'Há outras transferências em curso. Tenta daqui a pouco.' });
    open++;
    const abort = new AbortController(), stop = () => { if (!response.writableEnded) abort.abort(); };
    response.once('close', stop);
    try {
      const result = await upstream(user => '/remote.php/dav/files/' + [user, ...parts].map(encodeURIComponent).join('/'), { method: 'PUT', signal: abort.signal, body: () => request, duplex: 'half',
        headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': length, 'If-None-Match': '*' } });
      await result.body?.cancel();
      if (result.status === 201) return response.sendStatus(201);
      const [status, error] = { 412: [409, 'Já existe um ficheiro com esse nome. Muda o nome ou usa o Nextcloud.'], 409: [404, 'A pasta já não existe.'], 404: [404, 'A pasta já não existe.'], 507: [507, 'O Nextcloud não tem espaço livre.'], 403: [403, 'O Nextcloud não deixa escrever nesta pasta.'], 423: [409, 'O ficheiro está bloqueado no Nextcloud.'] }[result.status] ?? [502, 'O Nextcloud devolveu HTTP ' + result.status + '.'];
      // O resto do envio já não interessa: fecha a ligação em vez de receber tudo.
      if (!request.complete) response.set('Connection', 'close');
      return response.status(status).json({ error });
    } finally { open--; }
  }));
  // Cada parte falha sozinha: sem partilhas ainda mostra o espaço usado.
  app.get('/api/vault/estado', route(async (_request,response) => {
    const ocs = {headers:{'OCS-APIRequest':'true', Accept:'application/json'}};
    const body = async (path, options, parse) => { try { const r = await upstream(path, options); return r.ok ? parse(await r[parse === quota ? 'text' : 'json']()) : null; } catch { return null; } };
    const [space, server, shares] = await Promise.all([
      body(user => '/remote.php/dav/files/' + encodeURIComponent(user) + '/', {method:'PROPFIND',headers:{Depth:'0','Content-Type':'application/xml'},
        body:'<d:propfind xmlns:d="DAV:"><d:prop><d:quota-used-bytes/><d:quota-available-bytes/></d:prop></d:propfind>'}, quota),
      body(() => '/status.php', {headers:{Accept:'application/json'}}, serverState),
      body(() => '/ocs/v2.php/apps/files_sharing/api/v1/shares?format=json', ocs, shareSummary)]);
    if (!space && !server && !shares) return response.status(502).json({error:'O Nextcloud não devolveu o estado.'});
    return response.json({space, server, shares});
  }));
  const own = action => (request, response, next) => request.headers.origin === origin && request.headers['x-aegis-action'] === action ? next() : response.sendStatus(403);
  const failed = status => ({ 403: [403, 'O Nextcloud não deixa fazer isso aqui.'], 404: [404, 'Já não existe.'], 405: [409, 'Já existe uma pasta com esse nome.'], 409: [409, 'Já existe, ou a pasta de cima desapareceu.'] }[status] ?? [502, 'O Nextcloud devolveu HTTP ' + status + '.']);
  // Uma pasta nova dentro de uma que já existe. Como nos ficheiros, nada se move nem se apaga.
  app.post('/api/vault/pasta', own('vault'), body, route(async (request, response) => {
    const parts = segments(request.body?.path);
    if (!parts?.length || Buffer.byteLength(parts.at(-1)) > 250 || /^\.|[<>:"|?*]|[. ]$/.test(parts.at(-1))) return response.status(400).json({ error: 'Nome de pasta inválido.' });
    const result = await upstream(user => '/remote.php/dav/files/' + [user, ...parts].map(encodeURIComponent).join('/'), { method: 'MKCOL' });
    await result.body?.cancel();
    if (result.status === 201) return response.sendStatus(201);
    const [status, error] = failed(result.status);
    return response.status(status).json({ error });
  }));
  // Etiquetas do próprio Nextcloud: as que se põem aqui aparecem lá, e ao contrário.
  const ask = `<d:propfind xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns"><d:prop><oc:id/><oc:display-name/><oc:user-visible/><oc:user-assignable/></d:prop></d:propfind>`;
  async function tagList(path) {
    const r = await upstream(() => path, { method: 'PROPFIND', headers: { Depth: '1', 'Content-Type': 'application/xml' }, body: ask });
    if (r.status !== 207) { await r.body?.cancel(); throw Object.assign(new Error(), { status: 502, publicMessage: 'O Nextcloud não devolveu as etiquetas (HTTP ' + r.status + ').' }); }
    return tags(await r.text());
  }
  app.get('/api/vault/etiquetas', route(async (_request, response) => response.json(await tagList('/remote.php/dav/systemtags/'))));
  app.get('/api/vault/etiquetas/:file', route(async (request, response) => /^\d{1,15}$/.test(request.params.file)
    ? response.json(await tagList('/remote.php/dav/systemtags-relations/files/' + request.params.file + '/')) : response.status(400).json({ error: 'Ficheiro inválido.' })));
  app.post('/api/vault/etiquetas/:file', own('vault'), body, route(async (request, response) => {
    const { file } = request.params, { add, remove } = request.body ?? {}, name = typeof add === 'string' ? add.trim() : '', drop = typeof remove === 'string' && /^\d{1,15}$/.test(remove);
    if (!/^\d{1,15}$/.test(file) || Boolean(name) === drop || name.length > 40 || /[\u0000-\u001f\u007f/\\]/.test(name)) return response.status(400).json({ error: 'Escreve uma etiqueta até 40 caracteres.' });
    let id = remove;
    if (name) {
      const same = list => list.find(t => t.name.toLowerCase() === name.toLowerCase());
      let found = same(await tagList('/remote.php/dav/systemtags/'));
      if (!found) {
        const made = await upstream(() => '/remote.php/dav/systemtags/', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: () => JSON.stringify({ name, userVisible: true, userAssignable: true, canAssign: true }) });
        await made.body?.cancel();
        if (made.status !== 201) { const [status, error] = failed(made.status); return response.status(status).json({ error }); }
        found = same(await tagList('/remote.php/dav/systemtags/'));
      }
      if (!found) return response.status(502).json({ error: 'A etiqueta não apareceu no Nextcloud.' });
      id = found.id;
    }
    const result = await upstream(() => '/remote.php/dav/systemtags-relations/files/' + file + '/' + id, { method: name ? 'PUT' : 'DELETE' });
    await result.body?.cancel();
    // 409: o ficheiro já tinha essa etiqueta. 404 ao retirar: já não a tinha.
    if (![201, 204].includes(result.status) && !(name && result.status === 409) && !(drop && result.status === 404)) { const [status, error] = failed(result.status); return response.status(status).json({ error }); }
    return response.json(await tagList('/remote.php/dav/systemtags-relations/files/' + file + '/'));
  }));
  app.get('/api/vault/etiqueta/:id', route(async (request, response) => {
    if (!/^\d{1,15}$/.test(request.params.id)) return response.status(400).json({ error: 'Etiqueta inválida.' });
    const result = await upstream(user => '/remote.php/dav/files/' + encodeURIComponent(user) + '/', { method: 'REPORT', headers: { 'Content-Type': 'application/xml' },
      body: `<oc:filter-files ${space}><d:prop>${fields}</d:prop><oc:filter-rules><oc:systemtag>${request.params.id}</oc:systemtag></oc:filter-rules></oc:filter-files>` });
    if (result.status !== 207) { await result.body?.cancel(); return response.status(502).json({ error: 'O Nextcloud devolveu HTTP ' + result.status + ' ao filtrar.' }); }
    return response.json({ xml: await result.text() });
  }));
  // Fechar um link público ou dar-lhe um fim. Só links desta conta: uma partilha com uma pessoa não passa por aqui.
  app.post('/api/vault/partilhas/:id', (request, response, next) => {
    if (request.headers.origin !== origin || request.headers['x-aegis-action'] !== 'vault') return response.sendStatus(403);
    next();
  }, body, route(async (request, response) => {
    const { id } = request.params, { close, until } = request.body ?? {}, day = new Date().toISOString().slice(0, 10);
    const dated = typeof until === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(until) && !Number.isNaN(Date.parse(until)) && until > day && until < '2100';
    if (!/^\d{1,15}$/.test(id) || (close === true) === dated || (close !== undefined && close !== true) || (until !== undefined && !dated)) return response.status(400).json({ error: 'Pedido inválido. A data tem de ser a partir de amanhã.' });
    const path = () => '/ocs/v2.php/apps/files_sharing/api/v1/shares/' + id + '?format=json', headers = { 'OCS-APIRequest': 'true', Accept: 'application/json' };
    const found = await upstream(path, { headers }), share = found.ok ? (await found.json()).ocs?.data : null, item = Array.isArray(share) ? share[0] : share;
    if (item?.share_type !== 3) return response.status(404).json({ error: 'Esse link público já não existe.' });
    const result = await upstream(path, close ? { method: 'DELETE', headers } : { method: 'PUT', headers: { ...headers, 'Content-Type': 'application/x-www-form-urlencoded' }, body: () => new URLSearchParams({ expireDate: until }).toString() });
    if (!result.ok) return response.status(502).json({ error: 'O Nextcloud recusou a alteração (HTTP ' + result.status + ').' });
    return response.sendStatus(200);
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

const plain = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&amp;/g, '&');
export function tags(text) {
  return [...text.matchAll(/<(\w+:)?response>([\s\S]*?)<\/\1response>/g)].flatMap(([, , body]) => {
    const id = /<(?:\w+:)?id>(\d{1,15})</.exec(body)?.[1], name = /<(?:\w+:)?display-name>([^<]{1,200})</.exec(body)?.[1];
    // As invisíveis são do próprio Nextcloud.
    return id && name && !/<(?:\w+:)?user-visible>false</.test(body) ? [{ id, name: plain(name).slice(0, 64) }] : [];
  }).sort((a, b) => a.name.localeCompare(b.name, 'pt')).slice(0, 200);
}
export function versions(text) {
  return [...text.matchAll(/<(\w+:)?response>([\s\S]*?)<\/\1response>/g)].flatMap(([, , body]) => {
    const id = /\/versions\/\d+\/(\d{1,12})<\//.exec(body)?.[1], bytes = /<(?:\w+:)?getcontentlength>(\d{1,16})</.exec(body)?.[1];
    return id ? [{ id, at: Number(id), bytes: bytes ? Number(bytes) : null }] : [];
  }).sort((a, b) => b.at - a.at).slice(0, 50);
}
export function quota(xml) {
  const read = name => { const m = new RegExp('<(?:\\w+:)?' + name + '>(-?\\d{1,16})<').exec(xml); return m ? Number(m[1]) : null; };
  const used = read('quota-used-bytes'), free = read('quota-available-bytes');
  // O Nextcloud usa valores negativos quando não há limite ou não sabe calcular.
  return used === null || used < 0 ? null : {used, free:free !== null && free >= 0 ? free : null, unlimited:free === -3};
}
export function serverState(v) {
  return typeof v?.installed === 'boolean' ? {version:String(v.versionstring ?? '').slice(0,20), maintenance:v.maintenance === true, needsUpgrade:v.needsDbUpgrade === true} : null;
}
export function shareSummary(v, now = Date.now()) {
  if (!Array.isArray(v?.ocs?.data)) return null;
  const list = v.ocs.data, links = list.filter(s => s.share_type === 3);
  const open = links.filter(s => !s.password && !s.share_with);
  const expired = s => s.expiration && Date.parse(String(s.expiration).replace(' ', 'T')) < now;
  return {total:list.length, links:links.length, unprotected:open.length, noExpiry:links.filter(s => !s.expiration).length,
    review:open.filter(s => !expired(s)).slice(0,10).map(s => ({id:/^\d{1,15}$/.test(String(s.id)) ? String(s.id) : null, path:String(s.path ?? '').slice(0,200), expires:s.expiration ? String(s.expiration).slice(0,10) : null}))};
}
