import {useEffect,useState} from 'react';

type Task={id:string;title:string;last:number|null;due:number|null;state:'due'|'soon'|'ok'|'unknown';how:string};
type Metric={id:string;name:string;unit:string;before:number|null;after:number|null;worse:boolean};
type Data={tasks:Task[];windows:{id:number;start:number;finish:number;note:string}[];
  releases:{name:string;at:number;enough:boolean;before:number;after:number;metrics:Metric[];incidents:{before:number;after:number}|null}[]};
const words={due:'Está na altura',soon:'Em breve',ok:'Em dia',unknown:'Sem registo'};
const day=(s:number)=>new Date(s*1000).toLocaleDateString('pt-PT'),time=(s:number)=>new Date(s*1000).toLocaleString('pt-PT',{dateStyle:'short',timeStyle:'short'});
const n=(v:number|null)=>v===null?'—':v.toLocaleString('pt-PT',{maximumFractionDigits:1});

export default function Agenda(){
  const [data,set]=useState<Data|null>();
  useEffect(()=>{
    const controller=new AbortController();
    fetch('/api/autonomy/agenda',{signal:controller.signal}).then(async r=>set(r.ok?await r.json():null)).catch(()=>{if(!controller.signal.aborted)set(null);});
    return ()=>controller.abort();
  },[]);
  if(!data)return <div className="access-panel nexus"><h2>Calendário de manutenção</h2><p role="status">{data===null?'Calendário indisponível.':'A consultar…'}</p></div>;
  return <>
    <div className="access-panel nexus">
      <h2>Calendário de manutenção</h2>
      {data.windows.map(w=><p key={w.id}><strong>{time(w.start)} até {time(w.finish)}</strong>{w.note&&' · '+w.note}</p>)}
      <ul className="ag-list">{data.tasks.map(t=><li key={t.id}><span className={'ag-'+t.state}>{words[t.state]}</span><div><strong>{t.title}</strong><small>{t.due===null?'Nunca observado':(t.state==='due'?'Desde ':'Até ')+day(t.due)} · {t.how}</small></div></li>)}</ul>
      {!data.tasks.length&&<p>Sem dados do servidor para calcular as datas.</p>}
      <small>As datas vêm do que o servidor observou: último restauro ensaiado, idade das imagens e das credenciais. Marca uma manutenção em Avisos, Preferências.</small>
    </div>
    <div className="access-panel nexus">
      <h2>Depois de cada versão</h2>
      {!data.releases.length&&<p>Nenhuma versão instalada nos últimos 8 dias.</p>}
      {data.releases.map(r=><section key={r.name} className="ag-release"><h3>{time(r.at)}</h3>
        {!r.enough?<p>Ainda sem horas suficientes para comparar: {r.before} antes e {r.after} depois. Precisa de 3 de cada lado.</p>:<ul className="nexus-list">
          {r.metrics.map(m=><li key={m.id}><strong>{m.name}</strong><span>{n(m.before)} {m.unit}<small>antes</small></span><span className={m.worse?'iq-warn':''}>{n(m.after)} {m.unit}<small>depois</small></span></li>)}
          <li><strong>Incidentes por dia</strong><span>{n(r.incidents!.before)}<small>antes</small></span><span>{n(r.incidents!.after)}<small>depois</small></span></li></ul>}</section>)}
      <small>Até 24 horas de cada lado, sem a hora do deploy. Uma diferença não prova que a versão a causou.</small>
    </div>
  </>;
}
