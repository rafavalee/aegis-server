import {useEffect,useState,useReducer} from 'react';
import {assess,type Backup,type Finding} from './shield';
import {initial,observe,type Ledger} from './incidents';
import './shield.css';

const names={active:'Ativo',uncertain:'Sem confirmação',resolved:'Encerrado'};
const time=(t:number)=>new Date(t*1000).toLocaleString('pt-PT',{timeZone:'UTC'});
type Snapshot={at:number;issues:Finding[];rows:Ledger['rows']};
function duration(seconds:number){
  const n=Math.max(0,Math.floor(seconds));
  return n<60?n+' s':n<3600?Math.floor(n/60)+' min':Math.floor(n/3600)+' h '+Math.floor(n%3600/60)+' min';
}

const label={urgent:'Prioridade alta',review:'Rever',unknown:'Sem confirmação'};
export default function ShieldPanel({blocking,measuredAt}:{blocking?:string;measuredAt?:string}){
  const [remote,setRemote]=useState<Snapshot|null|undefined>();
  const [backup,setBackup]=useState<Backup|null|undefined>();
  const [now,setNow]=useState(()=>Date.now()/1000);
  useEffect(()=>{
    const controller=new AbortController();
    let timer:number;
    async function read(){
      try{
        const res=await fetch('/api/shield/incidents',{
          cache:'no-store',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(8000)])
        });
        if(res.ok){
          const snapshot=await res.json();
          if(!controller.signal.aborted)setRemote(snapshot);
          return;
        }
        if(!controller.signal.aborted)setRemote(null);
        const r=await fetch('/api/servidor/recovery',{
          cache:'no-store',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(8000)])
        });
        const value=r.ok?await r.json():null;
        if(!controller.signal.aborted) setBackup(value);
      }catch{if(!controller.signal.aborted){setRemote(null);setBackup(null);}}
      finally{if(!controller.signal.aborted) timer=window.setTimeout(read,15000);}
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
  const rows=remote?.rows??ledger.rows;
  const loading=remote===undefined || (remote===null && backup===undefined);
  const issues=remote?.issues??assess(recentDNS?blocking:undefined,measuredAt,recentBackup,now);
  const pending=rows.filter(r=>r.state==='uncertain').length;
  return <section className="shield-check" aria-labelledby="shield-heading">
    <span className="eyebrow">Pi-hole · Backup da Chérie</span>
    <h2 id="shield-heading">Estado das proteções</h2>
    <p role="status">{loading?'A consultar as fontes…':issues.length===0?
      (pending?'Há ocorrências por confirmar.':'Sem avisos nas verificações atuais.'):issues.length===1?'1 aviso ativo':issues.length+' avisos ativos'}</p>
    {!loading && issues.map(item=><div key={item.id} data-level={item.level}>
      <strong>{label[item.level]}</strong><span>{item.title}<small>{item.action}</small></span>
    </div>)}
    {remote ? <>
      <div className="shield-stats">
        <span>Ativos<b>{rows.filter(r=>r.state==='active').length}</b></span>
        <span>Por confirmar<b>{pending}</b></span>
        <span>Encerrados guardados<b>{rows.filter(r=>r.state==='resolved').length}</b></span>
      </div>
      <small>Recolha no servidor · {time(remote.at)} UTC · Continua com o navegador fechado.</small>
    </> : remote===null && <p role="alert">Histórico do servidor indisponível. Apenas a sessão local está visível.</p>}
    <details className="shield-history">
      <summary>{remote?'Histórico do servidor':'Histórico desta sessão'} ({rows.length})</summary>
      <small>Horas UTC · Até 20 avisos encerrados</small>
      {!rows.length && <p>Ainda não há ocorrências registadas.</p>}
      {rows.map(row=><div key={row.id+':'+row.first} data-level={row.state==='active'?row.level:'unknown'}>
        <strong>{names[row.state]}<small>{label[row.level]}</small></strong>
        <span>{row.title}
          <small>{row.source==='dns'?'Pi-hole':'Chérie'} · {row.count} {row.count===1?'leitura':'leituras'} · Início {time(row.first)} · Última {time(row.last)}</small>
          {row.resolved && <small>{time(row.resolved)} · Duração observada {duration(row.resolved-row.first)} · {row.note}</small>}
        </span>
      </div>)}
    </details>
  </section>;
}
