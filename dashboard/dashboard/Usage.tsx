import {useEffect,useState} from 'react';
type Data={since:number;memory:number;cpu:number;databases:{name:string;bytes:number}[];areas:{name:string;count:number;mean:number;max:number;failed:number}[]};
const n=(v:number)=>v.toLocaleString('pt-PT',{maximumFractionDigits:1}),mib=(v:number)=>n(v/1024**2)+' MiB';
export default function Usage(){
  const [data,set]=useState<Data|null>();
  useEffect(()=>{
    const controller=new AbortController();
    fetch('/api/servidor/dashboard',{signal:controller.signal}).then(async r=>set(r.ok?await r.json():null)).catch(()=>{if(!controller.signal.aborted)set(null);});
    return ()=>controller.abort();
  },[]);
  if(!data)return null;
  const hours=(Date.now()-data.since)/3600000;
  return <section className="panel"><h2>Consumo do dashboard</h2>
    <p>{mib(data.memory)} de memória · {n(100*data.cpu/Math.max(1,hours*3600))} % de um núcleo · {data.databases.map(d=>d.name+' '+mib(d.bytes)).join(' · ')}</p>
    <div className="table-wrap" tabIndex={0} role="group" aria-label="Tabela, desliza para o lado"><table><thead><tr>{['Módulo','Pedidos','Tempo médio','Máximo','Falhas'].map(h=><th key={h}>{h}</th>)}</tr></thead>
      <tbody>{data.areas.map(a=><tr key={a.name}><td>{a.name}</td><td>{a.count}</td><td>{n(a.mean)} ms</td><td>{n(a.max)} ms</td><td>{a.failed}</td></tr>)}</tbody></table></div>
    <small>Desde {new Date(data.since).toLocaleString('pt-PT',{dateStyle:'short',timeStyle:'short'})}. Não inclui os coletores do servidor.</small></section>;
}
