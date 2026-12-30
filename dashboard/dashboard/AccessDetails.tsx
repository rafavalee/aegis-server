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
  shares:{total:number;links:number;unprotected:number;noExpiry:number;review:{id:string|null;path:string;expires:string|null}[]}|null};
const size=(n:number)=>{const g=n>=1024**3;return (n/1024**(g?3:2)).toLocaleString('pt-PT',{maximumFractionDigits:1})+(g?' GiB':' MiB');};
type Link={id:string|null;path:string;expires:string|null};
const tomorrow=()=>new Date(Date.now()+86400000).toISOString().slice(0,10);
function PublicLink({link,changed}:{link:Link;changed:()=>void}){
  const [sure,ask]=useState(false);
  const [until,setUntil]=useState('');
  const [message,say]=useState('');
  async function send(body:object){
    say('');
    try{
      const r=await fetch('/api/vault/partilhas/'+link.id,{method:'POST',headers:{'Content-Type':'application/json','X-Aegis-Action':'vault'},body:JSON.stringify(body),signal:AbortSignal.timeout(10000)});
      if(r.ok)return changed();
      say((await r.json().catch(()=>null))?.error??'Não foi possível alterar.');
    }catch{say('Não foi possível alterar.');}
    ask(false);
  }
  return <li>{link.path} <small>{link.expires?'até '+link.expires.split('-').reverse().join('/'):'sem data de fim'}</small>
    {link.id&&<div className="fl-actions">
      <label>Acaba em <input type="date" min={tomorrow()} value={until} onChange={e=>setUntil(e.target.value)} aria-label={'Data de fim de '+link.path}/></label>
      <button type="button" disabled={!until} onClick={()=>send({until})}>Guardar data</button>
      {sure?<><button type="button" onClick={()=>send({close:true})}>Sim, fechar o link</button><button type="button" onClick={()=>ask(false)}>Não</button></>:<button type="button" onClick={()=>ask(true)} aria-label={'Fechar o link de '+link.path}>Fechar link</button>}</div>}
    {message&&<p role="status">{message}</p>}</li>;
}
function Cloud(){
  const [turn,again]=useState(0);
  const [state,set]=useState<CloudState|null>();
  useEffect(()=>{
    const controller=new AbortController();
    read<CloudState>('/api/vault/estado',controller.signal).then(set).catch(()=>{if(!controller.signal.aborted)set(null);});
    return ()=>controller.abort();
  },[turn]);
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
        <ul className="nexus-changes">{state.shares.review.map((s,i)=><PublicLink key={(s.id??s.path+i)+s.expires} link={s} changed={()=>again(n=>n+1)}/>)}</ul></>:
        <p>Nenhum link público ativo sem palavra-passe.</p>)}
      <small>Contam as partilhas feitas pela tua conta. Fechar um link não apaga o ficheiro: quem tiver o endereço deixa de o abrir.</small>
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

export default function AccessDetails({view,only}:{view:'vault'|'link';only:boolean}) {
  if(only)return <Apps/>;
  return view === 'vault' ? <Vault/> : <><Apps/><Inventory/><Link/><Nexus/></>;
}

