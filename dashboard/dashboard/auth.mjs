import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { passwordVerifier } from './password.mjs';
import { allows } from './accounts.mjs';
import { authRecord, totpStep } from './totp.mjs';
import { device, list } from './sessions.mjs';

const cookie = '__Host-aegis-session';
const lifetime = 12 * 60 * 60 * 1000;
const loginCookie = 'Path=/; Secure; HttpOnly; SameSite=Strict';

// Verificada quando a conta não existe, para o tempo de resposta não a denunciar.
const NOBODY = '0'.repeat(32) + ':' + '0'.repeat(64);

function loginPage(message = '', mfa = false, accounts = false) {
  return `<!doctype html><html lang="pt-PT"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Entrar · Aegis</title><style>
  *{box-sizing:border-box}body{margin:0;display:grid;place-items:center;min-height:100dvh;background:#0d0e12;color:#f1f0ee;font:16px system-ui}
  main{width:min(100% - 32px,420px);background:#14151b;border:1px solid #343540;border-radius:14px;padding:32px}
  h1{font:3rem Georgia,serif;margin:16px 0}p{color:#b4a4d6}label,input,button{display:block;width:100%}
  input,button{margin:8px 0 16px;padding:12px;border:1px solid #514a60;border-radius:8px;font:inherit}
  input{background:#0d0e12;color:inherit}button{background:#b4a4d6;color:#171322;cursor:pointer}small{color:#e58e96}
  </style><main><p>AEGIS · SOVEREIGN</p><h1>Entrar</h1>
  <form method="post" action="/login">${accounts ? '<label for="user">Conta (vazio para a principal)</label><input id="user" name="user" autocomplete="username" autocapitalize="none" maxlength="24">' : ''}<label for="password">Palavra-passe</label>
  <input id="password" name="password" type="password" autocomplete="current-password" required>
  ${mfa ? '<label for="code">Código de 6 dígitos' + (accounts ? ', se a conta o usar' : '') + '</label><input id="code" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]{6,8}" maxlength="8"' + (accounts ? '' : ' required') + '>' : ''}
  <button type="submit">Abrir dashboard</button>${message ? '<small role="alert">' + message + '</small>' : ''}</form></main></html>`;
}

export function installAuth(app, form, origin, hashFile, audit=()=>{}, listAccounts=()=>[]) {
  if (!origin || new URL(origin).origin !== origin || !origin.startsWith('https://')) {
    throw new Error('Configura AEGIS_ORIGIN com o endereço HTTPS do dashboard.');
  }
  // Relido a cada pedido: ligar ou desligar o MFA não exige reiniciar o container.
  const record = () => authRecord(readFileSync(hashFile, 'utf8'));
  passwordVerifier(record().password);
  const usedStep = new Map();
  // Uma falha a ler as contas nunca impede a entrada da principal.
  const accounts = () => { try { return listAccounts(); } catch { return []; } };
  const page = message => {
    const others = accounts();
    return loginPage(message, Boolean(record().secret) || others.some(a => a.secret), others.length > 0);
  };
  const sessions = new Map();
  const label=session=>session?session.name??'Principal':null;
  function event(kind,who=null){try{audit(kind,who);}catch{}}
  function remove(id,kind){const who=label(sessions.get(id));if(sessions.delete(id))event(kind,who);}
  const attempts = [];
  let checking = false;
  function sessionId(request) {
    const value = request.headers.cookie?.match(/(?:^|;\s*)__Host-aegis-session=([a-f0-9]{64})(?=;|$)/)?.[1];
    const session = value && sessions.get(value);
    // Remover ou mudar uma conta termina as sessões dela no pedido seguinte.
    if (session && session.expires > Date.now() && (session.name === null || current(session))) return value;
    if (value) remove(value,'expired');
  }
  const current = session => accounts().find(a => a.name === session.name && a.password === session.password);
  // null: conta principal. undefined: sem sessão.
  function account(request) {
    const session = sessions.get(sessionId(request));
    return session && (session.name === null ? null : current(session));
  }
  function prune() {
    const now = Date.now();
    for (const [id, session] of sessions) if (session.expires <= now) remove(id,'expired');
    while (attempts.length && attempts[0] <= now - 60000) attempts.shift();
  }

  // Só código e ligações do próprio dashboard. Os estilos em linha vêm da página de entrada e dos gráficos.
  const policy = "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' " + origin.replace('https:', 'wss:') +
    "; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
  app.use((_request, response, next) => {
    response.set('Cache-Control', 'no-store');
    response.set('X-Content-Type-Options', 'nosniff');
    response.set('X-Frame-Options', 'DENY');
    // Com no-referrer, o browser envia Origin: null no formulário de entrada e o login seria recusado.
    response.set('Referrer-Policy', 'same-origin');
    response.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    response.set('Content-Security-Policy', policy);
    next();
  });
  app.get('/login', (request, response) => {
    if (sessionId(request)) return response.redirect(303, '/');
    response.type('html').send(page());
  });
  const sameOrigin = (request, response, next) => {
    if (request.headers.origin !== origin) return response.sendStatus(403);
    next();
  };
  app.post('/login', sameOrigin, form, async (request, response) => {
    prune();
    if (checking || attempts.length >= 8) {
      event('limited');
      return response.status(429).set('Retry-After', '60').type('html').send(page('Aguarda um minuto antes de tentar novamente.'));
    }
    attempts.push(Date.now());
    checking = true;
    try {
      const typed = request.body?.user;
      const name = typeof typed === 'string' && typed.trim() ? typed.trim().toLowerCase() : null;
      const found = name === null ? record() : accounts().find(a => a.name === name);
      const { password, secret } = found ?? { password: NOBODY, secret: null };
      const correct = await passwordVerifier(password)(request.body?.password) && Boolean(found);
      const step = secret && correct ? totpStep(secret, request.body?.code?.replace?.(/ /g, ''), usedStep.get(name) ?? 0) : null;
      if (!correct || (secret && step === null)) {
        event('failed');
        return response.status(401).type('html').send(page(record().secret || accounts().length ? 'Dados de entrada incorretos.' : 'Palavra-passe incorreta.'));
      }
      if (step !== null) usedStep.set(name, step);
      remove(sessionId(request),'replaced');
      if (sessions.size >= 32) remove(sessions.keys().next().value,'replaced');
      const id = randomBytes(32).toString('hex');
      const now = Date.now();
      sessions.set(id, { expires: now + lifetime, name, password, start: now, seen: now, device: device(request.headers['user-agent']) });
      event('login',name??'Principal');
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
    const who = account(request);
    if (who !== undefined) {
      sessions.get(sessionId(request)).seen = Date.now();
      if (allows(who, request.method, request.path)) return next();
      return request.path.toLowerCase().startsWith('/api') ? response.status(403).json({ error: 'Sem permissão para esta área.' }) : response.sendStatus(403);
    }
    if (request.path.startsWith('/api/')) return response.status(401).json({ error: 'Inicia sessão no Aegis.' });
    return response.redirect(303, '/login');
  });
  // Só a conta principal chega aqui: estas rotas não pertencem a nenhuma área.
  app.get('/api/sessoes', (request, response) => { prune(); response.json(list(sessions, sessionId(request), Date.now())); });
  app.post('/api/sessoes/terminar', sameOrigin, (request, response) => {
    if (request.headers['x-aegis-action'] !== 'sessoes') return response.sendStatus(403);
    if (!request.is('application/json')) return response.sendStatus(415);
    const own = sessionId(request);
    for (const id of [...sessions.keys()]) if (id !== own) remove(id, 'logout');
    response.json(list(sessions, own, Date.now()));
  });
  app.get('/api/eu', (request, response) => {
    const who = account(request);
    response.json(who ? { name: who.name, admin: false, areas: who.areas } : { name: null, admin: true, areas: null });
  });
  // Mudar contas pede outra vez a palavra-passe principal, e o segundo fator se estiver ligado. Conta para o mesmo limite do login.
  async function confirm({ password, code } = {}) {
    prune();
    if (checking || attempts.length >= 8) return false;
    attempts.push(Date.now());
    checking = true;
    try {
      const own = record(), good = await passwordVerifier(own.password)(password);
      const step = good && own.secret ? totpStep(own.secret, code?.replace?.(/ /g, ''), usedStep.get(null) ?? 0) : null;
      if (!good || (own.secret && step === null)) { event('failed'); return false; }
      if (step !== null) usedStep.set(null, step);
      return true;
    } finally { checking = false; }
  }
  return { sessionId, origin, confirm, needsCode: () => Boolean(record().secret), who(request) { return label(sessions.get(sessionId(request))); }, account, may(request, area) { const who = account(request); return who === null || Boolean(who?.areas.includes(area)); }, active(){prune();return sessions.size;} };
}
