import {useEffect,useState} from 'react';
import './drills.css';

const labels={passed:'Concluído',partial:'Parcial',failed:'Falhou',interrupted:'Interrompido',error:'Erro',unknown:'Por confirmar',running:'Em curso'};
type State=keyof typeof labels;
type Test={state:State;seconds:number|null;age:number|null};
type Run={at:number;state:State;seconds:number|null;tests:Test[]};
type Feed={at:number;active:boolean|null;last:State;stale:boolean;runs:(Run|null)[]};
const names=['Nextcloud','Chérie','Immich','Atmosphere'],colours=['var(--accent)','var(--green)','var(--soft)','var(--rd-4)'];
const date=(t:number)=>new Date(t*1000).toLocaleString('pt-PT',{timeZone:'UTC',dateStyle:'short',timeStyle:'short'});
const duration=(s:number|null)=>s===null?'—':s.toLocaleString('pt-PT',{maximumFractionDigits:2})+' s';
const age=(s:number|null)=>s===null?'—':Math.floor(s/3600)+' h '+Math.floor(s%3600/60)+' min';

export default function RecoveryDrills(){
  const [feed,set]=useState<Feed|null>();
  const [chosen,pick]=useState<number>();
  const [limit,range]=useState(7);
  useEffect(()=>{
    const c=new AbortController();
    let timer:number;
    async function refresh(){
      try{
        const r=await fetch('/api/servidor/drills',{signal:c.signal,cache:'no-store'});
        if(!r.ok)throw Error();
        const d=await r.json();
        if(!c.signal.aborted)set(d);
      }catch{if(!c.signal.aborted)set(null);}
      finally{if(!c.signal.aborted)timer=window.setTimeout(refresh,60000);}
    }
    refresh();
    return ()=>{c.abort();clearTimeout(timer);};
  },[]);
  const rows=feed?.runs.slice(0,limit)??[];
  const item=rows.find(r=>r&&r.at===chosen)??rows[0];
  const max=Math.max(1,...rows.flatMap(r=>r?.tests.map(t=>t.seconds??0)??[]));
  return <section className="host-section rd129">
    <div className="rd-top"><div><span className="eyebrow">Continuidade · Laboratório local</span><h2>Recovery</h2></div>
      {feed&&<small>Recolha · {date(feed.at)} UTC</small>}</div>
    {!feed?<p role="status">{feed===null?'Resumo de recuperação indisponível.':'A consultar ensaios…'}</p>:<>
      {feed.stale&&<p className="notice">Recolha desatualizada. O histórico pode estar incompleto.</p>}
      <div className="rd-strip"><span>Backup Nextcloud · agendamento {feed.active===null?'por confirmar':feed.active?'ativo':'inativo'}</span>
      <span>Serviço neste arranque · {labels[feed.last]}</span></div>
      <div className="rd-layout"><div>
      <div className="rd-top"><h3>{chosen===undefined||item===rows[0]?'Último ensaio':'Ensaio selecionado'}</h3>
      {item&&<strong data-result={item.state}>{labels[item.state]}</strong>}</div>
      {item?<><div className="rd-total">{duration(item.seconds)}</div><small>{date(item.at)} UTC · tempo total com limpeza</small>
      {item.tests.map((t,i)=><div className="rd-test" key={i}>
        <div className="rd-top"><b><i className={'rd-dot rd-'+i}/>{names[i]}</b><b>{duration(t.seconds)}</b></div>
        <div className="rd-top"><small data-result={t.state}>{t.state==='passed'?'SHA-256 e restauro OK':labels[t.state]}</small><small>Idade da cópia · {age(t.age)}</small></div>
      </div>)}
      <small>Idade estimada no início do ensaio.</small></>:<p>{rows.length?'Registo inválido.':'Ainda sem ensaios.'}</p>}
      </div><div>
      <div className="rd-top"><h3>Duração por ensaio</h3><div>{[7,30].map(n=><button key={n} aria-pressed={limit===n} onClick={()=>{range(n);pick(undefined);}}>{n}</button>)}</div></div>
      <small>Últimos {limit} · {rows.length} {rows.length===1?'registo':'registos'} · UTC</small>
      <div className="rd-history">{rows.map((r,j)=>r?<button key={r.at} aria-pressed={item===r} onClick={()=>pick(r.at)} className="rd-row">
        <span>{date(r.at)} <small data-result={r.state}>{labels[r.state]}</small></span>
        {r.tests.map((t,i)=><span className="rd-line" key={i}><svg viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true">
        <rect width="100" height="6" fill="var(--rule)"/><rect width={(t.seconds??0)*100/max} height="6" fill={colours[i]}/></svg>
        <span aria-label={names[i]+' '+duration(t.seconds)}>{duration(t.seconds)}</span></span>)}
      </button>:<p key={j}>Registo ilegível</p>)}</div>
      <small>Seleciona um ensaio para consultar cada cópia.</small>
      </div></div>
      <details><summary>O que foi testado e o que falta validar</summary>
      <p>Nextcloud · base importada e cada ficheiro que ela conhece comparado com o arquivo. O ensaio de 21 de dezembro também abriu a página de login. Falta autenticação real.</p>
      <p>Chérie · arquivo local, PostgreSQL e permissões. Faltam o arranque da loja, as fotos externas e a confirmação da cópia no PC para este ensaio.</p>
      <p>Immich · base e até 50 fotografias, byte a byte. Atmosphere · certificados, credenciais e histórico, com um broker temporário.</p>
      <p>O laboratório usa o próprio servidor. A recuperação após perda do disco continua por testar.</p></details>
    </>}
  </section>;
}
