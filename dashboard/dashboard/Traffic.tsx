import {useEffect,useState} from 'react';

type Site={name:string;hours:number;latest:{hour:number;requests:number}|null;usual:number|null;state:'usual'|'high'|'low'|'learning'|'unknown';profile:(number|null)[];peak:number|null};
const words={usual:'Habitual',high:'Muito acima',low:'Muito abaixo',learning:'A aprender',unknown:'Sem leitura'};
const n=(v:number)=>v.toLocaleString('pt-PT');

export default function Traffic(){
  const [sites,set]=useState<Site[]|null>();
  useEffect(()=>{
    const controller=new AbortController();
    fetch('/api/intelligence/trafego',{signal:controller.signal}).then(async r=>set(r.ok?await r.json():null)).catch(()=>{if(!controller.signal.aborted)set(null);});
    return ()=>controller.abort();
  },[]);
  return <div className="access-panel nexus">
    <h2>Tráfego habitual</h2>
    {!sites?<p role="status">{sites===null?'Tráfego indisponível.':'A consultar…'}</p>:<ul className="nexus-list">{sites.map(s=>{
      const top=Math.max(1,...s.profile.map(v=>v??0)),known=s.profile.filter(v=>v!==null).length;
      return <li key={s.name}><strong>{s.name}</strong>
        <span className={s.state==='high'||s.state==='low'?'iq-warn':''}>{words[s.state]}</span>
        <span>{s.latest?n(s.latest.requests):'—'}<small>{s.latest?`pedidos entre as ${s.latest.hour} h e as ${(s.latest.hour+1)%24} h`:'última hora'}</small></span>
        <span>{s.usual===null?'—':n(s.usual)}<small>habitual a essa hora</small></span>
        {known>0&&<div className="tf-day" role="img" aria-label={`Pedidos habituais por hora, ${known} de 24 horas conhecidas`+(s.peak===null?'':`. Hora mais movimentada: ${s.peak} h`)}>
          {s.profile.map((v,h)=><i key={h} data-known={v!==null} style={{height:v===null?undefined:Math.max(4,100*v/top)+'%'}} title={h+' h · '+(v===null?'ainda sem registo':n(v)+' pedidos')}/>)}</div>}</li>;})}</ul>}
    <small>O habitual é a mediana da mesma hora nos últimos 28 dias, em Lisboa. Precisa de três dias. Os totais são estimados a partir de janelas de 15 minutos do Cloudflare.</small>
  </div>;
}
