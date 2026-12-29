import {useEffect,useState} from 'react';

type Device={ref:number;name:string|null;ip:string;vendor:string|null;first:number;last:number;queries:number;active:boolean;isNew:boolean};
const time=(s:number)=>s?new Date(s*1000).toLocaleString('pt-PT'):'—';

export default function Lan(){
  const [devices,set]=useState<Device[]|null>();
  useEffect(()=>{
    const controller=new AbortController();
    let timer:number;
    async function refresh(){
      try{
        const response=await fetch('/api/nexus/rede',{signal:controller.signal});
        const body=await response.json();
        set(response.ok?body.devices:null);
      }catch{if(!controller.signal.aborted)set(null);}
      finally{if(!controller.signal.aborted)timer=window.setTimeout(refresh,60000);}
    }
    refresh();
    return ()=>{controller.abort();window.clearTimeout(timer);};
  },[]);
  return <section className="access-panel nexus">
    <h2>Nexus · rede local <small>experimental</small></h2>
    {devices===undefined&&<p>A consultar o Pi-hole…</p>}
    {devices===null&&<p role="status">O Pi-hole não devolveu a lista de dispositivos.</p>}
    {devices&&<>
      <small>{devices.filter(d=>d.active).length} com consultas DNS nos últimos 10 min · {devices.length} conhecidos pelo Pi-hole</small>
      <ul className="nexus-list">{devices.map(d=><li key={d.ref}>
        <strong>{d.name||d.vendor||'Dispositivo'}{d.isNew&&<em>Novo</em>}<small>{d.ip}{d.name&&d.vendor?' · '+d.vendor:''}</small></strong>
        <span className={d.active?'nexus-up':''}>{d.active?'Ativo':'Sem consultas recentes'}</span>
        <span>{d.queries}<small>consultas</small></span>
        <small>Última consulta · {time(d.last)}</small>
      </li>)}</ul>
      <small>Só aparecem dispositivos que usaram o Pi-hole. Sem consultas não significa desligado.</small>
    </>}
  </section>;
}
