import {useState} from 'react';
import Sessions from './Sessions';
import People from './People';
import Trail from './Trail';
const labels={sshOK:'Autenticação aceite',sshEnd:'Sessão encerrada',sshFail:'Falha de autenticação',
  sudoOpen:'Sessão aberta',sudoEnd:'Sessão encerrada',sudoFail:'Falha de autenticação',
  login:'Sessão iniciada',logout:'Saída',expired:'Expiração observada',replaced:'Sessão substituída',
  restart:'Arranque do Shield',failed:'Palavra-passe incorreta',limited:'Limite de tentativas atingido'};
type Kind=keyof typeof labels;
type Peer={ref:string;host?:string|null;first:number;online:boolean};
export type Access={at:number;
  web?:{logins:number;failed:number;recent:number;active:number;partial:boolean;events:{at:number;kind:Kind;who?:string|null}[]};
  journal?:{unverified?:number|null;recent:number;partial:boolean;totals:{sshOK:number;sshFail:number;sudoOpen:number;sudoFail:number};events:[number,Kind][]};
  tail?:{peers:Peer[];changes:{at:number;ref:string}[]}};
const time=(s:number)=>new Date(s*1000).toLocaleString('pt-PT',{timeZone:'UTC'});
const source=(k:Kind)=>k.startsWith('ssh')?'SSH':k.startsWith('sudo')?'sudo':'Dashboard';

export default function AccessPanel({data,now,open}:{data?:Access;now:number;open:()=>void}){
  const [filter,set]=useState('Todos');
  const [limit,more]=useState(12);
  if(!data)return <section className="shield-check" role="status">A aguardar dados de acesso.</section>;
  const {web:w,journal:j,tail:t}=data;
  const events=[...(w?.events??[]),...(j?.events??[]).map(([at,kind])=>({at,kind,who:null}))]
    .filter(e=>filter==='Todos'||source(e.kind)===filter).sort((a,b)=>b.at-a.at);
  return <><section className="shield-check ax">
    <span className="eyebrow">Shield · Observação passiva · {time(now)} UTC</span>
    <div className="ax-head"><h2>Access</h2><button onClick={open}>Consultar incidentes →</button></div>
    <div className="shield-stats">
      <span>Sessões web ativas<b>{w?.active??'—'}</b></span>
      <span>Logins web · 24 h<b>{w?.logins??'—'}</b></span>
      <span>Entradas SSH · 24 h<b>{j?.totals.sshOK??'—'}</b></span>
      <span>Sessões sudo · 24 h<b>{j?.totals.sudoOpen??'—'}</b></span>
    </div>
    {(!j||!w||!t)&&<p role="status">Sem leitura recente · {[[j,'Diário'],[w,'Dashboard'],[t,'Tailscale']].filter(a=>!a[0]).map(a=>String(a[1])).join(' · ')}</p>}
    {!!j?.unverified&&<small>sudo · {j.unverified} sessões incluídas sem identificação do executável no diário.</small>}
    <div className="ax-grid"><div>
      <h3>Falhas de autenticação</h3>
      <small>Aviso a partir de 5 falhas em 10 minutos por serviço.</small>
      {[['Dashboard',w?.recent,w?.failed],['SSH',j?.recent,j?.totals.sshFail]].map(([name,recent,total])=>
        <div className="ax-meter" key={name}><strong>{name}</strong><b>{recent??'—'} / 5</b>
          {typeof recent==='number'&&<progress value={Math.min(5,recent)} max={5}/>}
          <small>{total??'—'} falhas nas últimas 24 h</small></div>)}
      <small>sudo · {j?.totals.sudoFail??'—'} falhas registadas em 24 h</small>
    </div><div>
      <h3>Tailscale</h3>
      {t&&<><small>{t.peers.filter(p=>p.online).length} online · {t.peers.length} pares visíveis · {t.changes.length} novos em 24 h</small>
        <div className="ax-scroll">{t.peers.map(p=><div key={p.ref} className="ax-peer">
          <div><strong>{p.host||'Dispositivo'} · {p.ref.slice(-4).toUpperCase()}</strong>
          <small><code>{p.ref}</code></small></div><b>{p.online?'Online':'Offline'}</b>
          <small>Primeira observação · {time(p.first)} UTC</small></div>)}</div>
        {t.changes.length>0&&<details><summary>Novos dispositivos</summary>{t.changes.map(c=><small key={c.ref}>{c.ref} · {time(c.at)} UTC</small>)}</details>}
        <small>Um novo par visível pode já pertencer à rede. A lista exclui o servidor.</small></>}
    </div></div>
    <div className="ax-head"><h3>Atividade · 24 h</h3><div className="shield-filters">
      <select aria-label="Filtrar atividade" value={filter} onChange={e=>{set(e.target.value);more(12);}}>
        {['Todos','Dashboard','SSH','sudo'].map(k=><option key={k}>{k}</option>)}</select></div></div>
    <small>Até 100 eventos web e 100 do diário local. Horas UTC. {data.at?'Recolha do servidor · '+time(data.at):''}</small>
    {(w?.partial||j?.partial)&&<p>Histórico parcial · limite de recolha atingido.</p>}
    {!events.length&&<p>Sem registos disponíveis para este filtro.</p>}
    {events.slice(0,limit).map(({kind,at,who},i)=><div key={i} className="ax-event">
      <time>{time(at)}</time><strong>{source(kind)}</strong>
      <span className={/fail|limited/i.test(kind)?'ax-warn':''}>{labels[kind]}{who&&' · '+who}</span></div>)}
    {events.length>limit&&<button onClick={()=>more(limit+20)}>Mostrar mais</button>}
  </section><Sessions/><People/><Trail/></>;
}
