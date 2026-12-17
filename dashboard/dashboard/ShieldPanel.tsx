import {useEffect,useState,useReducer} from 'react';
import {assess,type Backup} from './shield';
import {initial,observe} from './incidents';
import './shield.css';

const names={active:'Ativo',uncertain:'Sem confirmação',resolved:'Encerrado'};
const time=(t:number)=>new Date(t*1000).toISOString().slice(5,19).replace('T',' ');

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
  const [ledger,record]=useReducer(observe,initial);
  useEffect(()=>{
    if(backup!==undefined) record({blocking,measuredAt,backup,now});
  },[blocking,measuredAt,backup,now]);
  const recentDNS=Date.parse(measuredAt??'')/1000>=ledger.latest.dns;
  const recentBackup=backup && backup.measured>=ledger.latest.backup ? backup : null;
  const issues=assess(recentDNS?blocking:undefined,measuredAt,recentBackup,now);
  const pending=ledger.rows.filter(r=>r.state==='uncertain').length;
  return <section className="shield-check" aria-labelledby="shield-heading">
    <span className="eyebrow">Pi-hole · Backup da Chérie</span>
    <h2 id="shield-heading">Estado das proteções</h2>
    <p role="status">{backup===undefined?'A consultar as fontes…':issues.length===0?
      (pending?'Há ocorrências por confirmar.':'Sem avisos nas verificações atuais.'):issues.length===1?'1 aviso ativo':issues.length+' avisos ativos'}</p>
    {backup!==undefined && issues.map(item=><div key={item.id} data-level={item.level}>
      <strong>{label[item.level]}</strong><span>{item.title}<small>{item.action}</small></span>
    </div>)}
    <small>Estado atual · A atualização é automática enquanto esta página estiver aberta.</small>
    <details className="shield-history">
      <summary>Histórico desta sessão ({ledger.rows.length})</summary>
      <small>Enquanto este painel estiver aberto · Horas UTC · Até 20 avisos encerrados</small>
      {!ledger.rows.length && <p>Ainda não há ocorrências registadas.</p>}
      {ledger.rows.map(row=><div key={row.id+':'+row.first} data-level={row.state==='active'?row.level:'unknown'}>
        <strong>{names[row.state]}<small>{label[row.level]}</small></strong>
        <span>{row.title}
          <small>{row.source==='dns'?'Pi-hole':'Chérie'} · {row.count} {row.count===1?'leitura':'leituras'} · Início {time(row.first)} · Última {time(row.last)}</small>
          {row.resolved && <small>{time(row.resolved)} · {row.note}</small>}
        </span>
      </div>)}
    </details>
  </section>;
}
