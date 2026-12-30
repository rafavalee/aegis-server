import {useEffect,useRef,useState} from 'react';
import Agenda from './Agenda';

type Verdict='faria'|'espera'|'recusa';
type Decision={rule:string;uid:string;title:string;verdict:Verdict;reason:string;action:string|null};
type Rule={id:string;name:string;limit:number;enabled:boolean;minutes:number;revision:number;hours:{from:number;to:number}|null};
type View={at:number|null;stale:boolean;suspended:boolean;maintenance:{finish:number;note:string}|null;current:Decision[];log:(Decision&{id:number;at:number;ended:number|null})[];rules:Rule[];
  stats:{would:number;helped:number;alone:number;median:number|null;refused:number};recoveries?:{at:number;target:string;incident:string;result:'recuperado'|'falhou'|'incompleto';seconds:number|null}[]|null};
const verdicts:Record<Verdict,string>={faria:'Atuava agora',espera:'A aguardar',recusa:'Não atuava'};
const time=(s:number)=>new Date(s*1000).toLocaleString('pt-PT',{dateStyle:'short',timeStyle:'short'});
const minutes=(s:number)=>Math.max(1,Math.round(s/60))+' min';

function RuleRow({rule,save}:{rule:Rule;save:(r:Rule,enabled:boolean,minutes:number,hours:Rule['hours'])=>Promise<string>}){
  const [value,setValue]=useState(String(rule.minutes));
  const [message,setMessage]=useState('');
  useEffect(()=>setValue(String(rule.minutes)),[rule.minutes]);
  const go=async(enabled:boolean,hours=rule.hours)=>{
    const n=Number(value);
    if(!Number.isInteger(n)||n<5||n>240)return setMessage('Escolhe entre 5 e 240 minutos.');
    setMessage(await save(rule,enabled,n,hours));
  };
  return <li className="au-rule">
    <label className="nx-check"><input type="checkbox" checked={rule.enabled} onChange={e=>go(e.target.checked)}/> <strong>{rule.name}</strong></label>
    <form onSubmit={e=>{e.preventDefault();go(rule.enabled);}}><label>Espera <input type="number" min={5} max={240} value={value} onChange={e=>setValue(e.target.value)}/> min</label>
      <button disabled={Number(value)===rule.minutes}>Guardar</button>
      <label>Horário <select value={rule.hours?rule.hours.from+'-'+rule.hours.to:''} onChange={e=>go(rule.enabled,e.target.value?{from:+e.target.value.split('-')[0],to:+e.target.value.split('-')[1]}:null)}>
        <option value="">sempre</option><option value="8-23">de dia, 8 às 23 h</option><option value="23-8">de noite, 23 às 8 h</option><option value="1-6">madrugada, 1 às 6 h</option></select></label></form>
    <small>Máximo de {rule.limit} {rule.limit===1?'vez':'vezes'} por dia{message&&' · '+message}</small>
  </li>;
}

export default function Autonomy(){
  const [data,set]=useState<View|null>();
  const turn=useRef(0);
  useEffect(()=>{
    const controller=new AbortController();
    let timer:number;
    async function refresh(){
      const n=turn.current;
      try{
        const r=await fetch('/api/autonomy',{signal:controller.signal});
        const next=r.ok?await r.json():null;
        if(n===turn.current)set(next);
      }catch{if(!controller.signal.aborted)set(null);}
      finally{if(!controller.signal.aborted)timer=window.setTimeout(refresh,30000);}
    }
    refresh();
    return ()=>{controller.abort();window.clearTimeout(timer);};
  },[]);
  async function save(rule:Rule,enabled:boolean,wait:number,hours:Rule['hours']){
    try{
      const r=await fetch('/api/autonomy/regras/'+rule.id,{method:'POST',headers:{'Content-Type':'application/json','X-Aegis-Action':'autonomy'},
        body:JSON.stringify({revision:rule.revision,enabled,minutes:wait,hours}),signal:AbortSignal.timeout(8000)});
      if(!r.ok)return r.status===409?'Alterada noutra janela. Recarrega a página.':'Não foi possível guardar.';
      turn.current++;set(await r.json());return 'Guardado.';
    }catch{return 'Não foi possível guardar.';}
  }
  return <section className="access-view">
    <span className="eyebrow">Propõe · tu aprovas</span>
    <h1>Autonomy</h1>
    <p>Mostra o que o AEGIS faria perante uma falha, e porquê. O dashboard só propõe: não tem acesso ao Docker nem ao systemd. Quem executa é o <code>aegis-agir</code>, no terminal, uma ação de cada vez e só com a tua aprovação.</p>
    {data===undefined&&<p>A avaliar…</p>}
    {data===null&&<p role="status">Simulação indisponível.</p>}
    {data&&<>
      <div className="access-panel nexus">
        <h2>Agora</h2>
        {data.suspended&&<p role="status">Todas as regras estão suspensas. Retoma em Avisos, Preferências.</p>}
        {data.maintenance&&<p role="status">Em manutenção até {time(data.maintenance.finish)}. As regras esperam.</p>}
        {data.stale&&<p role="status">Sem avaliação recente.</p>}
        {!data.stale&&!data.suspended&&!data.current.length&&<p>Nada a fazer. Nenhum incidente aberto corresponde a uma regra ligada.</p>}
        {data.current.map(d=><section key={d.rule+d.uid} className={'dx-cause au-'+d.verdict}>
          <h3>{d.title} <small>{verdicts[d.verdict]}</small></h3><p>{d.reason}</p>{d.action&&<code>{d.action}</code>}</section>)}
      </div>
      <div className="access-panel nexus">
        <h2>Regras</h2>
        <ul className="au-rules">{data.rules.map(r=><RuleRow key={r.id} rule={r} save={save}/>)}</ul>
        <small>Todas param se a leitura não for atual, se houver outra causa provável, ou até 10 min depois de um arranque ou alteração. Bases de dados nunca entram.</small>
      </div>
      <div className="access-panel nexus">
        <h2>Recuperações feitas</h2>
        {!data.recoveries?.length&&<p>Nenhuma. A execução é feita no terminal, uma de cada vez e com a tua aprovação.</p>}
        {!!data.recoveries?.length&&<ul className="nexus-changes nx-events">{data.recoveries.map(r=><li key={r.at+r.target}><time>{time(r.at)}</time><strong>{r.incident}</strong>
          <span>{r.result==='recuperado'?'Recuperado':r.result==='falhou'?'Não recuperou. Precisa de ti':'Ficou a meio. Confirma o serviço'} · {r.target}{r.seconds!==null&&' · '+r.seconds+' s'}</span></li>)}</ul>}
      </div>
      <div className="access-panel nexus">
        <h2>Teria valido a pena?</h2>
        <div className="iq-stats">
          <span>Teria atuado<b>{data.stats.would}</b></span>
          <span>Recuperado com aprovação<b>{data.stats.helped}</b></span>
          <span>Resolveu-se sem ela<b>{data.stats.alone}</b></span>
          <span>Mediana até resolver<b>{data.stats.median===null?'—':minutes(data.stats.median)}</b></span>
          <span>Decidiu não atuar<b>{data.stats.refused}</b></span>
        </div>
        {!!data.log.length&&<ul className="nexus-changes nx-events">{data.log.slice(0,20).map(l=><li key={l.id}><time>{time(l.at)}</time><strong>{l.title}</strong>
          <span>{l.verdict==='faria'?'Faria: '+l.action+'.':'Não atuava. '+l.reason}{l.ended!==null&&' Encerrado '+minutes(l.ended-l.at)+' depois.'}</span></li>)}</ul>}
        <small>É este registo que diz se compensa ligar a execução. Memória local de 90 dias.</small>
      </div>
    </>}
    <Agenda/>
  </section>;
}
