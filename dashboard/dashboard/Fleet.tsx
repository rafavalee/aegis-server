import {useEffect,useState} from 'react';
type Machine={name:string;state:'ok'|'review'|'unknown';error:string|null;data:{cpu:number|null;memory:{total:number;used:number}|null;disk:{total:number;free:number}|null;temperature:number|null;uptime:number|null;
  threads:number|null;system:string|null;kernel:string|null;failed:number|null;reboot:boolean}|null};
type Data={at:number;stale:boolean;machines:Machine[]};
const words={ok:'Certo',review:'Rever',unknown:'Sem leitura'};
const n=(v:number)=>v.toLocaleString('pt-PT',{maximumFractionDigits:1}),gib=(v:number)=>n(v/1024**3);

export default function Fleet(){
  const [data,set]=useState<Data|null>();
  useEffect(()=>{
    const controller=new AbortController();
    let timer:number;
    async function refresh(){
      try{const r=await fetch('/api/servidor/frota',{signal:controller.signal});set(r.ok?await r.json():null);}
      catch{if(!controller.signal.aborted)set(null);}
      if(!controller.signal.aborted)timer=window.setTimeout(refresh,60000);
    }
    refresh();
    return ()=>{controller.abort();window.clearTimeout(timer);};
  },[]);
  // Quem tem só um servidor não precisa de ver uma secção vazia.
  if(!data?.machines.length)return null;
  const count=(s:Machine['state'])=>data.machines.filter(m=>m.state===s).length;
  return <section className="panel"><h2>Outras máquinas</h2>
    <p>{count('ok')} certas · {count('review')} a rever · {count('unknown')} sem leitura</p>
    {data.stale&&<p role="alert">A recolha parou há mais de 15 minutos. Os valores podem ter mudado.</p>}
    <div className="table-wrap" tabIndex={0} role="group" aria-label="Tabela, desliza para o lado"><table><thead><tr>{['Máquina','Estado','CPU','Memória','Disco livre','Temperatura','Ligada há','Sistema'].map(h=><th key={h}>{h}</th>)}</tr></thead>
      <tbody>{data.machines.map(({name,state,error,data:d})=><tr key={name}><td>{name}</td><td>{words[state]}{error&&<small> {error}</small>}{!!d?.failed&&<small> {d.failed} serviços falhados</small>}{d?.reboot&&<small> pede reinício</small>}</td>
        <td>{d?.cpu==null?'—':n(d.cpu)+' %'}</td><td>{d?.memory?gib(d.memory.used)+' de '+gib(d.memory.total)+' GiB':'—'}</td><td>{d?.disk?gib(d.disk.free)+' de '+gib(d.disk.total)+' GiB':'—'}</td>
        <td>{d?.temperature==null?'—':n(d.temperature)+' °C'}</td><td>{d?.uptime==null?'—':Math.floor(d.uptime/86400)+' dias'}</td><td>{d?.system??'—'}</td></tr>)}</tbody></table></div>
    <small>Recolhido por SSH a cada 5 minutos, com uma chave que só pode ler este estado.</small></section>;
}
