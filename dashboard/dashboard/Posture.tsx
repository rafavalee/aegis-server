import {useEffect,useState} from 'react';

type Level='ok'|'review'|'unknown';
type Report={at:number;stale:boolean;checks:{id:string;area:string;level:Level;text:string;how:string|null}[];networks:{name:string;containers:string[]}[];
  containers:{name:string;writable:number|null;readonly:boolean;locked:boolean;pinned:boolean;caps:string[];restarts:number;version:string|null;days:number|null}[];secrets:{name:string;days:number}[];
  hardware:{model:string|null;cpu:string|null;system:string|null;kernel:string|null;threads:number|null;memory:number|null;drives:{name:string;bytes:number;kind:string}[]}|null};
type Extension={id:string;name:string;at:number|null;stale:boolean;error:string|null;items:{level:Level;text:string;how:string|null}[]};
const words:Record<Level,string>={ok:'Certo',review:'Rever',unknown:'Por confirmar'};
const time=(s:number)=>new Date(s*1000).toLocaleString('pt-PT',{dateStyle:'short',timeStyle:'short'});
const age=(n:number)=>n===0?'hoje':n===1?'há 1 dia':'há '+n+' dias';

export default function Posture(){
  const [data,set]=useState<Report|null>();
  const [extensions,setExtensions]=useState<Extension[]>([]);
  useEffect(()=>{
    const controller=new AbortController();
    let timer:number;
    async function refresh(){
      try{const r=await fetch('/api/shield/servidor',{signal:controller.signal});set(r.ok?await r.json():null);}
      catch{if(!controller.signal.aborted)set(null);}
      try{const r=await fetch('/api/shield/extensoes',{signal:controller.signal});if(r.ok)setExtensions(await r.json());}catch{}
      if(!controller.signal.aborted)timer=window.setTimeout(refresh,300000);
    }
    refresh();
    return ()=>{controller.abort();window.clearTimeout(timer);};
  },[]);
  if(data===undefined)return <section className="shield-check"><p>A consultar…</p></section>;
  if(data===null)return <section className="shield-check"><h2>Servidor</h2><p role="status">Sem relatório. Falta instalar o coletor ou a recolha falhou.</p></section>;
  const count=(l:Level)=>data.checks.filter(c=>c.level===l).length;
  const areas=[...new Set(data.checks.map(c=>c.area))];
  return <section className="shield-check">
    <span className="eyebrow">Debian · {time(data.at)}</span>
    <h2>Servidor</h2>
    {data.stale&&<p role="alert">Este relatório tem mais de duas horas. O estado pode ter mudado.</p>}
    <div className="shield-stats"><span>Certo<b>{count('ok')}</b></span><span>Rever<b>{count('review')}</b></span><span>Por confirmar<b>{count('unknown')}</b></span></div>
    {areas.map(a=><div key={a}><h3>{a}</h3>{data.checks.filter(c=>c.area===a).map(c=><div key={c.id} data-level={c.level==='ok'?'good':c.level}>
      <strong>{words[c.level]}</strong><div>{c.text}{c.how&&<small>{c.how}</small>}</div></div>)}</div>)}
    {extensions.map(e=><div key={e.id}><h3>{e.name} <small>extensão{e.at!==null&&' · '+time(e.at)}</small></h3>
      {e.error&&<p role="status">{e.error}</p>}{!e.error&&e.stale&&<p role="status">Recolha antiga. Os estados podem ter mudado.</p>}
      {e.items.map((c,i)=><div key={i} data-level={e.stale?'unknown':c.level==='ok'?'good':c.level}><strong>{e.stale?'Antigo':words[c.level]}</strong><div>{c.text}{c.how&&<small>{c.how}</small>}</div></div>)}</div>)}
    {data.hardware&&<><h3>Equipamento</h3><p className="shield-line">{[data.hardware.model,data.hardware.cpu,data.hardware.threads&&data.hardware.threads+' threads',data.hardware.memory&&(data.hardware.memory/1024**3).toLocaleString('pt-PT',{maximumFractionDigits:1})+' GiB de memória'].filter(Boolean).join(' · ')}</p>
      <p className="shield-line">{[data.hardware.system,data.hardware.kernel&&'kernel '+data.hardware.kernel,...data.hardware.drives.map(d=>d.name+' '+d.kind+' '+Math.round(d.bytes/1e9)+' GB')].filter(Boolean).join(' · ')}</p></>}
    <h3>Permissões de escrita</h3>
    <div className="table-wrap" tabIndex={0} role="group" aria-label="Tabela, desliza para o lado"><table><thead><tr>{['Container','Pastas do servidor','Raiz','Ganhar privilégios','Capacidades extra','Versão'].map(h=><th key={h}>{h}</th>)}</tr></thead>
      <tbody>{data.containers.map(c=><tr key={c.name}><td>{c.name}</td><td>{c.writable===null?'—':c.writable?c.writable+' com escrita':'Nenhuma'}</td>
        <td>{c.readonly?'Só leitura':'Escrita'}</td><td>{c.locked?'Impedido':'Possível'}</td><td>{c.caps.join(', ')||'Nenhuma'}</td><td>{c.pinned?'Fixa':'Móvel'}</td></tr>)}</tbody></table></div>
    <small>Versão móvel: a imagem pode mudar numa atualização sem mudar de nome. Os volumes do Docker não contam como pastas do servidor.</small>
    <h3>Versões</h3>
    <div className="table-wrap" tabIndex={0} role="group" aria-label="Tabela, desliza para o lado"><table><thead><tr>{['Container','Versão indicada','Imagem criada','Reinícios'].map(h=><th key={h}>{h}</th>)}</tr></thead>
      <tbody>{data.containers.map(c=><tr key={c.name}><td>{c.name}</td><td>{c.version??'—'}</td><td>{c.days===null?'—':age(c.days)}</td><td>{c.restarts}</td></tr>)}</tbody></table></div>
    <small>Uma imagem com muitos meses pode ter correções por aplicar. Os reinícios contam desde que o container foi criado.</small>
    <h3>Redes Docker</h3>
    {data.networks.map(n=><p className="shield-line" key={n.name}><strong>{n.name}</strong> · {n.containers.join(' · ')}</p>)}
    {!!data.secrets.length&&<><h3>Idade das credenciais</h3>
      {data.secrets.map(s=><p className="shield-line" key={s.name}>{s.name} · escrita {age(s.days)}</p>)}
      <small>Conta desde a última escrita do ficheiro. Copiar ou repor o ficheiro também muda esta data.</small></>}
  </section>;
}
