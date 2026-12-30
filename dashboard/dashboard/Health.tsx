import {useEffect,useState} from 'react';

type Row={name:string;at:number|null;limit:number;state:'ok'|'late'|'broken'|'absent'};
type Data={late:number;sources:Row[];databases:{name:string;bytes:number}[]};
const words={ok:'A tempo',late:'Atrasada',broken:'Ilegível',absent:'Por instalar'};
const age=(s:number)=>s<90?Math.max(0,Math.round(s))+' s':s<5400?Math.round(s/60)+' min':(s/3600).toLocaleString('pt-PT',{maximumFractionDigits:1})+' h';

export default function Health(){
  const [data,set]=useState<Data&{at:number}|null>();
  useEffect(()=>{
    const controller=new AbortController();
    let timer:number;
    async function refresh(){
      try{const r=await fetch('/api/servidor/saude',{signal:controller.signal});set(r.ok?await r.json():null);}
      catch{if(!controller.signal.aborted)set(null);}
      if(!controller.signal.aborted)timer=window.setTimeout(refresh,60000);
    }
    refresh();
    return ()=>{controller.abort();window.clearTimeout(timer);};
  },[]);
  if(!data?.sources)return <section className="host-section"><h2>Saúde do AEGIS</h2><p role="status">{data===undefined?'A consultar…':'Sem leitura.'}</p></section>;
  return <section className="host-section"><h2>Saúde do AEGIS</h2>
    <p>{data.late?data.late+(data.late===1?' recolha a precisar de ti.':' recolhas a precisar de ti.'):'Todas as recolhas instaladas estão a tempo.'}</p>
    <div className="table-wrap" tabIndex={0} role="group" aria-label="Tabela, desliza para o lado"><table><thead><tr>{['Recolha','Estado','Última leitura','Esperada até'].map(h=><th key={h}>{h}</th>)}</tr></thead>
      <tbody>{data.sources.map(s=><tr key={s.name}><td>{s.name}</td><td className={s.state==='late'||s.state==='broken'?'iq-warn':''}>{words[s.state]}</td><td>{s.at===null?'—':'há '+age(data.at-s.at)}</td><td>{age(s.limit)}</td></tr>)}</tbody></table></div>
    <small>Uma recolha que se cala conta como problema, mesmo que o último valor fosse bom. Bases do dashboard: {data.databases.map(d=>d.name+' '+(d.bytes/1048576).toLocaleString('pt-PT',{maximumFractionDigits:1})+' MiB').join(', ')}.</small></section>;
}
