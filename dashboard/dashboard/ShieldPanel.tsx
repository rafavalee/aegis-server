import AccessPanel,{type Access} from './AccessPanel';
import EdgePanel from './EdgePanel';
import type {Edge} from './edge';
import {type Report} from './perimeter';
import type {History} from './containers';
import {useEffect,useRef,useState} from 'react';
import type {Ledger} from './incidents';
import type {Finding} from './shield';
import './shield.css';

type Entry={kind:string;at:number;text?:string};
type Row=Ledger['rows'][number]&{uid:string;events:Entry[];actions:Entry[]};
type Snapshot={dockerRefs?:Record<string,string>;access?:Access;notifications?:{state:"ready"|"failed"|"waiting"|"off";at:number;count:number;last:number|null};edge?:Edge;cloud?:Report;docker?:History;at:number;rows:Row[];issues:Finding[]};
const sources={dns:'Pi-hole',backup:'Chérie',docker:'Docker',cf:'Cloudflare',edge:'HTTP',access:'Access'};
const levels={urgent:'Alta',review:'Revisão',unknown:'Indefinida'};
const states={active:'Ativo',uncertain:'Por confirmar',resolved:'Encerrado'};
const labels:Record<string,string>={...states,opened:'Aberto',note:'Nota',ack:'Reconhecido'};
const time=(t:number)=>new Date(t*1000).toLocaleString('pt-PT',{timeZone:'UTC'});
const short=(r:Row)=>'INC-'+r.uid.slice(0,8).toUpperCase();
function duration(s:number){
  const n=Math.max(0,Math.round(s));
  return n<60?n+' s':n<3600?Math.floor(n/60)+' min':Math.floor(n/3600)+' h '+Math.floor(n%3600/60)+' min';
}
function exportRows(rows:Row[]){
  const clean=rows.map(({uid,id,source,state,level,first,last,resolved,count,events,actions})=>
    ({uid,id,source,state,level,first,last,resolved,count,events,actions:actions.map(({kind,at})=>({kind,at}))}));
  const url=URL.createObjectURL(new Blob([JSON.stringify({exported:new Date(),rows:clean},null,2)],{type:'application/json'}));
  const link=document.createElement('a');
  link.href=url;link.download='AEGIS-Shield.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
}

export default function ShieldPanel({access,perimeter,containers,incidents,open}:{access:boolean;perimeter:boolean;containers:boolean;incidents:boolean;open:()=>void}){
  const [data,setData]=useState<Snapshot|null>();
  const [failed,setFailed]=useState(false);
  const [filters,setFilters]=useState<Record<string,string>>({});
  const [draft,setDraft]=useState<Record<string,string>>({});
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(false);
  const sequence=useRef(0);
  useEffect(()=>{
    let timer:number;
    const controller=new AbortController();
    async function read(){
      const n=sequence.current;
      try{
        const res=await fetch('/api/shield/incidents',{cache:'no-store',
          signal:AbortSignal.any([controller.signal,AbortSignal.timeout(8000)])});
        if(!res.ok)throw Error();
        const value=await res.json();
        if(n===sequence.current&&!controller.signal.aborted){setData(value);setFailed(false);}
      }catch{if(n===sequence.current&&!controller.signal.aborted)setFailed(true);}
      finally{if(!controller.signal.aborted)timer=window.setTimeout(read,15000);}
    }
    read();return ()=>{controller.abort();window.clearTimeout(timer);};
  },[]);
  async function change(r:Row,kind:'note'|'ack'){
    if(busy||failed)return;
    setBusy(true);setMessage('');sequence.current++;
    try{
      const res=await fetch('/api/shield/incidents/'+r.uid+'/actions',{method:'POST',
        headers:{'Content-Type':'application/json','X-Aegis-Action':'shield'},
        signal:AbortSignal.timeout(8000),
        body:JSON.stringify({kind,revision:r.actions.length,text:kind==='note'?draft[r.uid]:undefined})});
      if(!res.ok){setMessage(res.status===409?'O incidente mudou ou atingiu o limite. Confirma o histórico.':'Não foi possível guardar a alteração.');return;}
      setData(await res.json());
      if(kind==='note')setDraft(d=>({...d,[r.uid]:''}));
      setMessage(short(r)+' · '+(kind==='note'?'Nota guardada.':'Reconhecimento registado.'));
    }catch{setMessage('Sem confirmação. Verifica o histórico antes de repetir.');}
    finally{sequence.current++;setBusy(false);}
  }
  if(!data)return <p role="status">{failed?'Recolha indisponível. A tentar novamente…':'A consultar o servidor…'}</p>;
  if(access)return <AccessPanel data={failed?undefined:data.access} now={data.at} open={open}/>;
  if(perimeter)return <EdgePanel data={failed?undefined:data.edge} cloud={failed?undefined:data.cloud} open={open}/>;
  if(containers){
    const items=data.docker?.current?.items??[];
    const stale=failed||data.issues.some(f=>f.id==='docker.unknown');
    return <section className="shield-check">
      <span className="eyebrow">Docker · {data.docker?.current?time(data.docker.current.at)+' UTC':'Sem leitura'}</span>
      <h2>Containers</h2>
      {stale&&<p role="alert">Recolha indisponível. Os dados anteriores podem estar desatualizados.</p>}
      <div className="shield-stats"><span>Em execução<b>{items.length}</b></span>
        <span>Privilegiados<b>{items.filter(i=>i.privileged).length}</b></span>
        <span>Socket Docker<b>{items.filter(i=>i.socket).length}</b></span>
        <span>Rede host<b>{items.filter(i=>i.network==='host').length}</b></span></div>
      <small>Configuração declarada. O utilizador efetivo pode ser diferente. O modo só de leitura refere-se à raiz.</small>
      <div className="table-wrap"><table><thead><tr>{['Nome','Privilegiado','Socket','Raiz','Rede','Utilizador','Reinício'].map(h=><th key={h}>{h}</th>)}</tr></thead>
      <tbody>{items.map(i=><tr key={i.name}><td>{i.name}<small>Telegram · {data.dockerRefs?.[i.name]}</small></td><td>{i.privileged?'Sim':'Não'}</td><td>{i.socket?'Sim':'—'}</td><td>{i.readonly?'Leitura':'Escrita'}</td><td>{i.network==='other'?'Outra':i.network}</td><td>{i.user==='default'?'Padrão':i.user==='custom'?'Definido':'root'}</td><td>{i.restart}</td></tr>)}</tbody></table></div>
      <h3>Alterações observadas</h3>
      {!data.docker?.changes.length&&<p>Sem alterações desde a primeira recolha.</p>}
      {data.docker?.changes.map((c,i)=><p key={i} className="shield-line"><time>{time(c.at)}</time> · {c.name} · {c.detail} · ref. {data.dockerRefs?.[c.name]}</p>)}
    </section>;
  }
  const {rows,issues,notifications:n}=data;
  const channel=!n?'Sem registo':n.state==='off'?'Desligado':failed||data.at-n.at>150||n.at>data.at+10?'Sem leitura recente':
    {ready:'Ativo',failed:'Erro de envio',waiting:'A aguardar produção compatível'}[n.state];
  const closed=rows.filter(r=>r.state==='resolved');
  const pending=rows.filter(r=>r.state==='uncertain');
  const visible=rows.filter(r=>(!filters.source||r.source===filters.source)&&
    (!filters.level||r.level===filters.level)&&(!filters.state||r.state===filters.state));
  const stream=rows.flatMap(r=>[...r.events,...r.actions].map(e=>({...e,row:r}))).sort((a,b)=>b.at-a.at);
  function filter(key:string,name:string,map:Record<string,string>){
    return <label>{name}<select value={filters[key]??''} onChange={e=>setFilters({...filters,[key]:e.target.value})}>
      <option value="">Todos</option>{Object.entries(map).map(([v,l])=><option key={v} value={v}>{l}</option>)}
    </select></label>;
  }
  return <section className="shield-check">
    {failed&&<p role="alert" className="notice">Ligação interrompida. Últimos dados guardados, ações suspensas.</p>}
    <span className="eyebrow">Pi-hole · Chérie · Docker · Cloudflare · {time(data.at)} UTC</span>
    <h2>{incidents?'Incidentes':'Estado das proteções'}</h2>
    {!incidents?<><p role="status">{failed?'Estado atual desconhecido.':issues.length?
      'Avisos na última recolha: '+issues.length:pending.length?'Há ocorrências por confirmar.':'Sem avisos nas verificações atuais.'}</p>
    <div className="shield-stats">
      <span>Ativos<b>{rows.filter(r=>r.state==='active').length}</b></span>
      <span>Por confirmar<b>{pending.length}</b></span>
      <span>Encerrados guardados<b>{closed.length}</b></span>
      <span>Duração média observada<b>{closed.length?duration(closed.reduce((n,r)=>n+r.resolved!-r.first,0)/closed.length):'—'}</b></span>
    </div>
    {issues.map(i=><div key={i.id} data-level={i.level}><strong>{levels[i.level]}</strong><span>{i.title}<small>{i.action}</small></span></div>)}
    <button onClick={open}>Consultar incidentes →</button>
    <h3>Notificações · Telegram</h3>
    <p className="shield-line">Produção · {channel}{n&&<> · {n.count} mensagens confirmadas</>}</p>
    {n&&<small>Verificação {time(n.at)} UTC · {n.last?'Último envio '+time(n.last)+' UTC':'Sem envios automáticos confirmados'}</small>}
    <h3>Atividade recente</h3>
    {!stream.length&&<p>Ainda não há alterações registadas.</p>}
    {stream.slice(0,6).map((e,i)=><p className="shield-line" key={i}><time>{time(e.at)}</time> {short(e.row)} · {labels[e.kind]} · {e.row.title}</p>)}
    <small>Recolha no servidor · A média considera apenas os incidentes encerrados guardados e inclui períodos sem observações.</small>
    </>:<>
    <div className="shield-filters">{filter('source','Origem',sources)}{filter('state','Estado',states)}{filter('level','Prioridade',levels)}
      <button disabled={!visible.length} onClick={()=>exportRows(visible)}>Exportar JSON sem notas</button>
    </div>
    <small>{visible.length} de {rows.length} · Até 20 encerrados · As notas são eliminadas com o incidente. Não introduzas credenciais nem dados pessoais.</small>
    <p role="status">{message}</p>
    {!visible.length&&<p>{rows.length?'Nenhum resultado para estes filtros.':'Ainda não há incidentes registados.'}</p>}
    {visible.map(r=>{
      const ack=r.actions.some(a=>a.kind==='ack');
      const count=r.actions.filter(a=>a.kind==='note').length;
      return <details className="shield-case" key={r.uid}>
        <summary><span>{short(r)} · {sources[r.source]} · {states[r.state]} · Prioridade {levels[r.level]}{ack?' · Reconhecido':''}</span><strong>{r.title}</strong></summary>
        <p>{r.resolved?r.note:r.action}</p>
        <small>{r.count} {r.count===1?'leitura':'leituras'} · Última deteção {time(r.last)} UTC {r.resolved?'· Duração '+duration(r.resolved-r.first):''}</small>
        {[...r.events,...r.actions].sort((a,b)=>a.at-b.at).map((e,i)=><p className="shield-line" key={i}><time>{time(e.at)}</time> {labels[e.kind]} {e.text}</p>)}
        {!ack&&!r.resolved&&<button disabled={busy||failed} onClick={()=>change(r,'ack')}>Reconhecer incidente</button>}
        <label>Nota de investigação ({count}/12)<textarea maxLength={500} rows={2} disabled={busy||count>=12}
          value={draft[r.uid]??''} onChange={e=>setDraft({...draft,[r.uid]:e.target.value})}/></label>
        <button disabled={busy||failed||count>=12||!draft[r.uid]?.trim()} onClick={()=>change(r,'note')}>Guardar nota</button>
      </details>;
    })}</>}
  </section>;
}
