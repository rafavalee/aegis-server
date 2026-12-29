import {useEffect,useState} from 'react';

type Node={ref:string;host:string|null;first:number;last:number;visible:boolean;online:boolean|null;isNew:boolean;samples:number;availability:number|null};
export type NexusView={at:number;since:number;fresh:boolean;devices:Node[];changes:{at:number;ref:string;host:string|null;online:boolean}[]};
const time=(s:number)=>new Date(s*1000).toLocaleString('pt-PT');
const name=(d:{host:string|null;ref:string})=>(d.host||'Dispositivo')+' · '+d.ref.slice(-4).toUpperCase();

export function NexusList({data}:{data:NexusView}){
  return <>
    <small>Histórico desde {time(data.since)} · última recolha {time(data.at)}{!data.fresh&&' · sem recolha recente'}</small>
    <ul className="nexus-list">{data.devices.map(d=><li key={d.ref}>
      <strong>{name(d)}{d.isNew&&<em>Novo</em>}</strong>
      <span className={d.online?'nexus-up':''}>{d.online===null?'Estado desconhecido':d.online?'Online':'Offline'}</span>
      <span>{d.availability===null||d.samples<10?'A recolher':Math.floor(d.availability*100)+' % online'}<small>{d.samples} {d.samples===1?'recolha':'recolhas'} · 24 h</small></span>
      <small>Primeira observação · {time(d.first)}</small>
    </li>)}</ul>
    <h3>Mudanças de estado</h3>
    {!data.changes.length&&<p>Sem mudanças desde o início da observação.</p>}
    {!!data.changes.length&&<ul className="nexus-changes">{data.changes.map((c,i)=><li key={i}>
      <time>{time(c.at)}</time> {name(c)} ficou {c.online?'online':'offline'}</li>)}</ul>}
    <small>A percentagem conta só as recolhas feitas. Períodos sem recolha não entram.</small>
  </>;
}

export default function Nexus(){
  const [data,set]=useState<NexusView|null>();
  useEffect(()=>{
    const controller=new AbortController();
    let timer:number;
    async function refresh(){
      try{
        const response=await fetch('/api/shield/incidents',{signal:controller.signal});
        const body=await response.json();
        set(response.ok?body.nexus??null:null);
      }catch{if(!controller.signal.aborted)set(null);}
      finally{if(!controller.signal.aborted)timer=window.setTimeout(refresh,60000);}
    }
    refresh();
    return ()=>{controller.abort();window.clearTimeout(timer);};
  },[]);
  return <section className="access-panel nexus">
    <h2>Nexus · histórico de presença <small>experimental</small></h2>
    {data===undefined&&<p>A consultar o histórico…</p>}
    {data===null&&<p role="status">Sem histórico disponível. Requer o Shield e a recolha Access.</p>}
    {data&&<NexusList data={data}/>}
  </section>;
}
