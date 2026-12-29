import { useEffect, useState } from 'react';
import Nexus from './Nexus';
import Inventory from './Inventory';
import Apps from './Apps';

type Entry = {name:string; path:string; folder:boolean};
type Activity = {id:number; time:string; subject:string};
type Device = {name:string;address:string;online:boolean|null};
type Topology = {measuredAt:string;state:string;self:Device|null;peers:Device[]};

async function read<T>(url:string, signal:AbortSignal):Promise<T> {
  const response = await fetch(url, {signal});
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Dados indisponíveis.');
  return result;
}

function parseFolder(xml:string, folder:string):Entry[] {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.documentElement.namespaceURI !== 'DAV:' || doc.documentElement.localName !== 'multistatus') throw new Error('Resposta WebDAV inválida.');
  const entries:Entry[] = [];
  for (const row of Array.from(doc.getElementsByTagNameNS('DAV:', 'response'))) {
    const href = row.getElementsByTagNameNS('DAV:', 'href')[0]?.textContent;
    if (!href) continue;
    const url = new URL(href, 'http://localhost');
    const parts = url.pathname.split('/').filter(Boolean);
    if (parts.length < 4 || parts.slice(0,3).join('/') !== 'remote.php/dav/files') continue;
    const path = parts.slice(4).map(decodeURIComponent).join('/');
    if (!path || path === folder) continue;
    entries.push({path, name:path.split('/').at(-1)!, folder:row.getElementsByTagNameNS('DAV:','collection').length > 0});
  }
  return entries.sort((a,b)=>Number(b.folder)-Number(a.folder) || a.name.localeCompare(b.name,'pt-PT'));
}

type CloudState={space:{used:number;free:number|null;unlimited:boolean}|null;server:{version:string;maintenance:boolean;needsUpgrade:boolean}|null;
  shares:{total:number;links:number;unprotected:number;noExpiry:number;review:{path:string;expires:string|null}[]}|null};
const size=(n:number)=>{const g=n>=1024**3;return (n/1024**(g?3:2)).toLocaleString('pt-PT',{maximumFractionDigits:1})+(g?' GiB':' MiB');};
function Cloud(){
  const [state,set]=useState<CloudState|null>();
  useEffect(()=>{
    const controller=new AbortController();
    read<CloudState>('/api/vault/estado',controller.signal).then(set).catch(()=>{if(!controller.signal.aborted)set(null);});
    return ()=>controller.abort();
  },[]);
  return <section className="access-panel nexus">
    <h2>Estado do Nextcloud</h2>
    {state===undefined&&<p>A consultar…</p>}
    {state===null&&<p role="status">O Nextcloud não devolveu o estado.</p>}
    {state&&<>
      <div className="iq-stats">
        <span>Espaço usado<b>{state.space?size(state.space.used):'—'}</b></span>
        <span>Espaço livre<b>{state.space?.free!=null?size(state.space.free):state.space?.unlimited?'Sem limite':'—'}</b></span>
        <span>Partilhas<b>{state.shares?.total??'—'}</b></span>
        <span>Links públicos<b>{state.shares?.links??'—'}</b></span>
      </div>
      {state.server&&<p>Versão {state.server.version||'desconhecida'}{state.server.maintenance&&' · em manutenção'}{state.server.needsUpgrade&&' · precisa de concluir uma atualização'}</p>}
      {state.shares&&(state.shares.review.length?<><h3>Links públicos sem palavra-passe</h3>
        <ul className="nexus-changes">{state.shares.review.map((s,i)=><li key={s.path+i}>{s.path} <small>{s.expires?'até '+s.expires.split('-').reverse().join('/'):'sem data de fim'}</small></li>)}</ul></>:
        <p>Nenhum link público ativo sem palavra-passe.</p>)}
      <small>Só leitura. Contam as partilhas feitas pela tua conta.</small>
    </>}
  </section>;
}

function Vault() {
  const [folder,setFolder] = useState('');
  const [entries,setEntries] = useState<Entry[]>();
  const [activity,setActivity] = useState<Activity[]>();
  const [filesError,setFilesError] = useState('');
  const [activityError,setActivityError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    read<{xml:string}>('/api/vault/ficheiros?path='+encodeURIComponent(folder),controller.signal)
      .then(value=>setEntries(parseFolder(value.xml,folder)))
      .catch(error=>{if(!controller.signal.aborted)setFilesError(error.message);});
    return ()=>controller.abort();
  }, [folder]);
  useEffect(() => {
    const controller = new AbortController();
    read<Activity[]>('/api/vault/atividade',controller.signal).then(setActivity)
      .catch(error=>{if(!controller.signal.aborted)setActivityError(error.message);});
    return ()=>controller.abort();
  }, []);
  function openFolder(path:string) {
    if (path === folder) return;
    setEntries(undefined); setFilesError(''); setFolder(path);
  }
  return <>
    <Cloud/>
    <section className="access-panel vault-files">
      <h2>Ficheiros</h2>
      <code>/{folder}</code>
      {folder && <button onClick={()=>openFolder(folder.split('/').slice(0,-1).join('/'))}>Subir um nível</button>}
      {filesError && <p role="status">{filesError}</p>}
      {!entries && !filesError && <p>A consultar a pasta…</p>}
      {entries && (entries.length ? <ul>{entries.map(item=><li key={item.path}>
        {item.folder ? <button onClick={()=>openFolder(item.path)}>{item.name} →</button> : item.name}
      </li>)}</ul> : <p>Pasta vazia.</p>)}
    </section>
    <section className="access-panel vault-files">
      <h2>Atividade recente</h2>
      {activityError && <p role="status">{activityError}</p>}
      {!activity && !activityError && <p>A consultar atividade…</p>}
      {activity && (activity.length ? <ul>{activity.map(item=><li key={item.id}>
        {item.subject} <small>{item.time && new Date(item.time).toLocaleString('pt-PT')}</small></li>)}</ul> : <p>Sem atividade disponível.</p>)}
    </section>
  </>;
}

function Link() {
  const [topology,setTopology] = useState<Topology | null>();
  const [error,setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    let timer:number;
    async function refresh() {
      try { setTopology(await read<Topology | null>('/api/link/dispositivos',controller.signal));setError(false); }
      catch { if (!controller.signal.aborted) setError(true); }
      finally { if (!controller.signal.aborted) timer = window.setTimeout(refresh,30000); }
    }
    refresh();
    return ()=>{controller.abort();window.clearTimeout(timer);};
  },[]);
  // Uma recolha com mais de um dia já não descreve a rede: o Nexus tem os estados atuais.
  if(topology&&Date.now()-Date.parse(topology.measuredAt)>86400000)return null;
  return <section className="access-panel">
    <h2>Dispositivos visíveis na tailnet</h2>
    {error && <p role="status">Não foi possível obter a recolha Tailscale.</p>}
    {topology === undefined && !error && <p>A consultar a topologia…</p>}
    {topology === null && <p>À espera da primeira recolha no ASUS.</p>}
    {topology && <>
      <small>Recolhido em {new Date(topology.measuredAt).toLocaleString('pt-PT')} · {topology.state}</small>
      {Date.now()-Date.parse(topology.measuredAt)>3600000 && <p role="status">Recolha antiga: os estados abaixo não são atuais. Vê o Nexus.</p>}
      <div className="link-topology">
        <p><strong>{topology.self?.name ?? 'Servidor'}</strong> · {topology.self?.address ?? '—'}</p>
        <ul aria-label="Pares conhecidos pelo ASUS">{topology.peers.map((device,index)=><li key={device.address + '-' + index}>
          <strong>{device.name}</strong> <code>{device.address}</code>
          <span>{device.online === null ? 'Estado desconhecido' : device.online ? 'Online na recolha' : 'Offline na recolha'}</span>
        </li>)}</ul>
        {!topology.peers.length && <p>Sem pares visíveis nesta recolha.</p>}
      </div>
    </>}
  </section>;
}

export default function AccessDetails({view}:{view:'vault'|'link'}) {
  return view === 'vault' ? <Vault/> : <><Apps/><Inventory/><Link/><Nexus/></>;
}

