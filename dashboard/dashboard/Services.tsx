import {useEffect,useState} from 'react';

type Node={id:string;name:string;needs:string[];state:'ok'|'down'|'affected'|'unknown';cause:string|null;reaches:string[]};
type Data={dependencies:Node[];containers:{days:number;services:{name:string;share:number;readings:number;days:number}[]}[]};
const share=new Intl.NumberFormat('pt-PT',{style:'percent',minimumFractionDigits:1,maximumFractionDigits:2});
const words={ok:'A funcionar',down:'Em falha',affected:'Afetado',unknown:'Por confirmar'};
const order={down:0,affected:1,unknown:2,ok:3};

export default function Services(){
  const [data,set]=useState<Data|null>();
  const [days,setDays]=useState(7);
  useEffect(()=>{
    const controller=new AbortController();
    let timer:number;
    async function refresh(){
      try{const r=await fetch('/api/intelligence/servicos',{signal:controller.signal});set(r.ok?await r.json():null);}
      catch{if(!controller.signal.aborted)set(null);}
      if(!controller.signal.aborted)timer=window.setTimeout(refresh,60000);
    }
    refresh();
    return ()=>{controller.abort();window.clearTimeout(timer);};
  },[]);
  if(!data?.dependencies)return <div className="access-panel nexus"><h2>Dependências</h2><p role="status">{data===undefined?'A consultar…':'Serviços indisponíveis.'}</p></div>;
  const list=[...data.dependencies].sort((a,b)=>order[a.state]-order[b.state]),period=data.containers.find(c=>c.days===days)!;
  return <>
    <div className="access-panel nexus">
      <h2>Dependências</h2>
      <ul className="nexus-list">{list.map(n=><li key={n.id}><strong>{n.name}</strong>
        <span className={n.state==='ok'?'nexus-up':n.state==='unknown'?'':'iq-warn'}>{words[n.state]}</span>
        <span>{n.needs.length?n.needs.join(', '):'Nada'}<small>precisa de</small></span>
        <span>{n.cause??(n.reaches.length?n.reaches.join(', '):'Nada')}<small>{n.cause?'origem provável':'também afeta'}</small></span></li>)}</ul>
      <small>Quando uma base falha, o que depende dela aparece como afetado e não como outra avaria.</small>
    </div>
    <div className="access-panel nexus">
      <h2>Containers a correr</h2>
      <div className="nx-tools"><div role="group" aria-label="Período dos containers">{[7,30,90].map(d=><button key={d} aria-pressed={d===days} onClick={()=>setDays(d)}>{d} dias</button>)}</div></div>
      {!period.services.length?<p>Precisa de uma hora de registo.</p>:<ul className="nexus-list">{period.services.map(s=><li key={s.name}><strong>{s.name}</strong>
        <span>{share.format(s.share)}<small>das leituras</small></span><span>{s.readings}<small>leituras</small></span><span>{s.days}<small>{s.days===1?'dia':'dias'}</small></span></li>)}</ul>}
      <small>Uma leitura por minuto. Um container a correr pode ainda assim não responder: para os sites, vê a Disponibilidade.</small>
    </div>
  </>;
}
