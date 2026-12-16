import {useEffect,useState} from 'react';
import {assess,type Backup} from './shield';
import './shield.css';

const label={urgent:'Prioridade alta',review:'Rever',unknown:'Sem confirmação'};
export default function ShieldPanel({blocking,measuredAt}:{blocking?:string;measuredAt?:string}){
  const [backup,setBackup]=useState<Backup|null|undefined>();
  const [now,setNow]=useState(()=>Date.now()/1000);
  useEffect(()=>{
    const controller=new AbortController();
    let timer:number;
    async function read(){
      try{
        const r=await fetch('/api/servidor/recovery',{
          cache:'no-store',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(8000)])
        });
        const value=r.ok?await r.json():null;
        if(!controller.signal.aborted) setBackup(value);
      }catch{if(!controller.signal.aborted) setBackup(null);}
      finally{if(!controller.signal.aborted) timer=window.setTimeout(read,60000);}
    }
    read();
    const clock=window.setInterval(()=>setNow(Date.now()/1000),15000);
    return ()=>{controller.abort();window.clearTimeout(timer);window.clearInterval(clock);};
  },[]);
  const issues=assess(blocking,measuredAt,backup??null,now);
  return <section className="shield-check" aria-labelledby="shield-heading">
    <span className="eyebrow">Pi-hole · Backup da Chérie</span>
    <h2 id="shield-heading">Estado das proteções</h2>
    <p role="status">{backup===undefined?'A consultar as fontes…':issues.length===0?
      'Sem avisos nas verificações atuais.':issues.length===1?'1 aviso ativo':issues.length+' avisos ativos'}</p>
    {backup!==undefined && issues.map(item=><div key={item.id} data-level={item.level}>
      <strong>{label[item.level]}</strong><span>{item.title}<small>{item.action}</small></span>
    </div>)}
    <small>Estado atual · A atualização é automática enquanto esta página estiver aberta.</small>
  </section>;
}
