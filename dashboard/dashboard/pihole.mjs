import { readFile } from 'node:fs/promises';

const routes = {
  summary: 'stats/summary', blocking: 'dns/blocking', history: 'history',
  clientHistory: 'history/clients', allowed: 'stats/top_domains?count=10',
  blocked: 'stats/top_domains?blocked=true&count=10', clients: 'stats/top_clients?count=10',
  blockedClients: 'stats/top_clients?blocked=true&count=10', upstreams: 'stats/upstreams',
  log: 'queries?length=50',
};

export function piDashboard({ base = 'http://127.0.0.1:8082/api/', request = fetch,
  password = async () => (await readFile((process.env.AEGIS_SECRETS_DIR ?? '/run/secrets') + '/pihole', 'utf8')).trimEnd() } = {}) {
  let sid, pending, cached, expires = 0;
  async function call(path, options) {
    const response = await request(base + path, { redirect: 'error', signal: AbortSignal.timeout(5000), ...options });
    if (!response.ok) throw Object.assign(new Error('HTTP ' + response.status), { status: response.status });
    return response.json();
  }
  let signingIn;
  async function login() {
    const auth = await call('auth', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: await password() }) });
    if (!auth.session?.valid || !auth.session.sid) throw Object.assign(new Error('Autenticação recusada'), {status:401});
    sid = auth.session.sid;
  }
  async function collect(retry = true, selection = routes) {
    if (!sid) await (signingIn ??= login().finally(()=>{signingIn=undefined;}));
    const active=sid;
    const entries = await Promise.all(Object.entries(selection).map(async ([key, path]) => {
      try { return [key, await call(path, { headers: { 'X-FTL-SID': active } }), null]; }
      catch (error) { return [key, null, error.status ?? 503]; }
    }));
    if (entries.some(([, , code]) => code === 401)) {
      if(active===sid) sid = undefined;
      if (retry) return collect(false,selection);
    }
    return { measuredAt: new Date().toISOString(), data: Object.fromEntries(entries.map(([k,v]) => [k,v])),
      missing: entries.filter(([, , code]) => code).map(([key]) => key) };
  }
  const dashboard = async () => {
    if (Date.now() < expires) return cached;
    pending ??= collect().catch(error => ({error: error.status === 401 || error.status === 403
      ? 'O Pi-hole recusou a credencial da aplicação.' : 'Não foi possível consultar a API do Pi-hole.'}))
      .then(value => { cached = value; expires = Date.now() + 15000; return value; })
      .finally(() => { pending = undefined; });
    return pending;
  };
  // Reuse authentication without fetching clients, domains or the query log in the background.
  let lan, lanExpires = 0;
  dashboard.network=async()=>{
    if(Date.now()>=lanExpires){
      lan=collect(true,{network:'network/devices?max_devices=200&max_addresses=5'}).catch(()=>({data:{}}));
      lanExpires=Date.now()+60000;
    }
    return (await lan).data.network;
  };
  dashboard.filterState=()=>collect(true,{blocking:routes.blocking});
  return dashboard;
}
