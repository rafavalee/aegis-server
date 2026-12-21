import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { passwordVerifier } from './password.mjs';

const cookie = '__Host-aegis-session';
const lifetime = 12 * 60 * 60 * 1000;
const loginCookie = 'Path=/; Secure; HttpOnly; SameSite=Strict';

function loginPage(message = '') {
  return `<!doctype html><html lang="pt-PT"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Entrar · Aegis</title><style>
  *{box-sizing:border-box}body{margin:0;display:grid;place-items:center;min-height:100dvh;background:#0d0e12;color:#f1f0ee;font:16px system-ui}
  main{width:min(100% - 32px,420px);background:#14151b;border:1px solid #343540;border-radius:14px;padding:32px}
  h1{font:3rem Georgia,serif;margin:16px 0}p{color:#b4a4d6}label,input,button{display:block;width:100%}
  input,button{margin:8px 0 16px;padding:12px;border:1px solid #514a60;border-radius:8px;font:inherit}
  input{background:#0d0e12;color:inherit}button{background:#b4a4d6;color:#171322;cursor:pointer}small{color:#e58e96}
  </style><main><p>AEGIS · SOVEREIGN</p><h1>Entrar</h1>
  <form method="post" action="/login"><label for="password">Palavra-passe</label>
  <input id="password" name="password" type="password" autocomplete="current-password" required>
  <button type="submit">Abrir dashboard</button>${message ? '<small role="alert">' + message + '</small>' : ''}</form></main></html>`;
}

export function installAuth(app, form, origin, hashFile, audit=()=>{}) {
  if (!origin || new URL(origin).origin !== origin || !origin.startsWith('https://')) {
    throw new Error('Configura AEGIS_ORIGIN com o endereço HTTPS do dashboard.');
  }
  const verify = passwordVerifier(readFileSync(hashFile, 'utf8').trim());
  const sessions = new Map();
  function event(kind){try{audit(kind);}catch{}}
  function remove(id,kind){if(sessions.delete(id))event(kind);}
  const attempts = [];
  let checking = false;
  function sessionId(request) {
    const value = request.headers.cookie?.match(/(?:^|;\s*)__Host-aegis-session=([a-f0-9]{64})(?=;|$)/)?.[1];
    if (value && (sessions.get(value) ?? 0) > Date.now()) return value;
    if (value) remove(value,'expired');
  }
  function prune() {
    const now = Date.now();
    for (const [id, expiry] of sessions) if (expiry <= now) remove(id,'expired');
    while (attempts.length && attempts[0] <= now - 60000) attempts.shift();
  }

  app.use((_request, response, next) => {
    response.set('Cache-Control', 'no-store');
    response.set('X-Content-Type-Options', 'nosniff');
    response.set('X-Frame-Options', 'DENY');
    next();
  });
  app.get('/login', (request, response) => {
    if (sessionId(request)) return response.redirect(303, '/');
    response.type('html').send(loginPage());
  });
  const sameOrigin = (request, response, next) => {
    if (request.headers.origin !== origin) return response.sendStatus(403);
    next();
  };
  app.post('/login', sameOrigin, form, async (request, response) => {
    prune();
    if (checking || attempts.length >= 8) {
      event('limited');
      return response.status(429).set('Retry-After', '60').type('html').send(loginPage('Aguarda um minuto antes de tentar novamente.'));
    }
    attempts.push(Date.now());
    checking = true;
    try {
      if (!(await verify(request.body?.password))) {
        event('failed');
        return response.status(401).type('html').send(loginPage('Palavra-passe incorreta.'));
      }
      remove(sessionId(request),'replaced');
      if (sessions.size >= 32) remove(sessions.keys().next().value,'replaced');
      const id = randomBytes(32).toString('hex');
      sessions.set(id, Date.now() + lifetime);
      event('login');
      return response.set('Set-Cookie', `${cookie}=${id}; ${loginCookie}; Max-Age=${lifetime / 1000}`).redirect(303, '/');
    } finally {
      checking = false;
    }
  });
  app.post('/logout', sameOrigin, (request, response) => {
    remove(sessionId(request),'logout');
    response.set('Set-Cookie', `${cookie}=; ${loginCookie}; Max-Age=0`).redirect(303, '/login');
  });
  app.use((request, response, next) => {
    if (sessionId(request)) return next();
    if (request.path.startsWith('/api/')) return response.status(401).json({ error: 'Inicia sessão no Aegis.' });
    return response.redirect(303, '/login');
  });
  return { sessionId, origin, active(){prune();return sessions.size;} };
}
