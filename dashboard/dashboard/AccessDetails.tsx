import { useEffect, useState } from 'react';
import Nexus from './Nexus';
import Inventory from './Inventory';
import Apps from './Apps';
import Files from './Files';

type Activity = {id:number; time:string; subject:string};
type Device = {name:string;address:string;online:boolean|null};
type Topology = {measuredAt:string;state:string;self:Device|null;peers:Device[]};

async function read<T>(url:string, signal:AbortSignal):Promise<T> {
  const response = await fetch(url, {signal});
  // Um intermediário pode responder com HTML: a mensagem tem de continuar a fazer sentido.
  const result = await response.json().catch(() => null);
  if (!response.ok) throw new Error(result?.error || 'Dados indisponíveis.');
  return result;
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
  const [activity,setActivity] = useState<Activity[]>();
  const [activityError,setActivityError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    read<Activity[]>('/api/vault/atividade',controller.signal).then(setActivity)
      .catch(error=>{if(!controller.signal.aborted)setActivityError(error.message);});
    return ()=>controller.abort();
  }, []);
  return <>
    <Cloud/>
    <Files/>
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

