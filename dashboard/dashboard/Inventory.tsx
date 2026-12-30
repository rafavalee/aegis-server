import {useEffect,useRef,useState} from 'react';
import Lan from './Lan';
import NetMap from './NetMap';
import NexusMap from './NexusMap';
import DevicePanel from './DevicePanel';
import Timeline from './Timeline';
import Presence from './Presence';
import {TYPES} from './devices.mjs';
import {kindName,kinds,order,states,time,title,type Device,type Service,type View} from './nexus-view';

const filters=['todos','casa','serviços','externo','por classificar'] as const;
type Filter=typeof filters[number];

function matches(d:Device,filter:Filter,query:string){
  const group=d.kind==='tailnet'?'externo':'casa';
  return (filter==='todos'||filter===group||filter==='externo'&&d.also.some(a=>a.kind==='tailnet')||filter==='por classificar'&&d.trust==='unknown')&&
    (!query||[title(d),d.vendor,...d.ips,...d.also.map(title)].join(' ').toLowerCase().includes(query));
}

function Row({d,on,pick}:{d:Device;on:boolean;pick:()=>void}){
  const details=[d.type||d.guess?TYPES[d.type??d.guess!]:null,d.ips[0]??(d.lastIp?'último IP '+d.lastIp:null),d.name||d.role?d.vendor:null,d.private?'MAC privado':null,d.link,...d.also.map(a=>kindName[a.kind])].filter(Boolean).join(' · ');
  return <li>
    <strong><button className="nx-pick" aria-pressed={on} onClick={pick}>{title(d)}</button>{d.isNew&&<em>Novo</em>}{d.trust==='unknown'&&<em className="nx-todo">Por classificar</em>}
      <small>{details||(d.kind==='fisico'?'Sem endereço nas últimas 24 h':d.kind==='tailnet'?'Par da rede privada':'Leituras por MQTT')}</small></strong>
    <span className={'nx-state nx-'+d.state}>{states[d.state]}</span>
    <span>{d.present===null||d.samples<10?'A recolher':Math.round(d.present*100)+' %'}<small>presença · 24 h</small></span>
    <small>{d.seen?'Última prova · '+time(d.seen):'Sem prova de presença'}</small>
  </li>;
}

export default function Inventory(){
  const [view,setView]=useState<View|null>();
  const [services,setServices]=useState<Service[]>([]);
  const [selected,select]=useState<number|null>(null);
  // O painel abre junto ao mapa. Quem escolhe na lista, mais abaixo, tem de o ver.
  const show=(id:number)=>{select(id);window.setTimeout(()=>document.querySelector('.nx-panel')?.scrollIntoView({block:'center'}),50);};
  const [filter,setFilter]=useState<Filter>('todos');
  const [text,setText]=useState('');
  const [state,setState]=useState('');
  const [from,setFrom]=useState('');
  const [type,setType]=useState('');
  const [message,setMessage]=useState('');
  const saved=useRef(0);
  useEffect(()=>{
    const controller=new AbortController();
    let timer:number;
    const get=async(url:string)=>{
      try{const r=await fetch(url,{signal:controller.signal});return r.ok?await r.json():null;}catch{return null;}
    };
    async function refresh(){
      const n=saved.current;
      const [next,shield]=await Promise.all([get('/api/nexus/inventario'),get('/api/shield/incidents')]);
      if(controller.signal.aborted)return;
      // Uma leitura pedida antes de gravar não pode repor o valor antigo.
      if(n===saved.current)setView(next);
      const docker=shield?.docker?.current,fresh=Date.now()/1000-(docker?.at??0)<180;
      setServices((docker?.items??[]).map((c:{name:string})=>({name:c.name,up:fresh?true:null})));
      timer=window.setTimeout(refresh,60000);
    }
    refresh();
    return ()=>{controller.abort();window.clearTimeout(timer);};
  },[]);
  if(view===undefined)return <section className="access-panel nexus"><h2>Nexus</h2><p>A juntar as fontes…</p></section>;
  if(view===null)return <><NetMap/><Lan/></>;
  const query=text.trim().toLowerCase(),{coverage}=view;
  const shown=new Set(view.devices.filter(d=>matches(d,filter,query)&&(!state||(state==='ligado'?['confirmada','estimada'].includes(d.state):!['confirmada','estimada'].includes(d.state)))&&
    (!from||d.from.includes(from))&&(!type||(d.type??d.guess??'')===type)).map(d=>d.id));
  const device=view.devices.find(d=>d.id===selected);
  const home=view.devices.filter(d=>d.kind==='fisico');
  const count=(f:(d:Device)=>boolean)=>home.filter(f).length;
  const update=(next:View)=>{saved.current++;setView(next);};
  async function join(a:number,b:number){
    const d=view!.devices.find(x=>x.id===a);
    if(!d)return;
    setMessage('');
    try{
      const r=await fetch('/api/nexus/dispositivos/'+a,{method:'POST',headers:{'Content-Type':'application/json','X-Aegis-Action':'nexus'},signal:AbortSignal.timeout(8000),
        body:JSON.stringify({revision:d.revision,name:d.name&&d.name!==d.autoName?d.name:'',trust:d.trust==='unknown'?'known':d.trust,track:d.track,same:b})});
      if(r.ok)update(await r.json());else setMessage('Não foi possível juntar. Recarrega a página.');
    }catch{setMessage('Não foi possível juntar.');}
  }
  const label=(id:number)=>{const d=view!.devices.find(x=>x.id===id);return d?title(d)+(d.ips[0]??d.lastIp?' ('+(d.ips[0]??d.lastIp)+')':''):'';};
  const visible=(name:string)=>(filter==='todos'||filter==='serviços')&&(!query||name.toLowerCase().includes(query));
  return <>
    <section className="access-panel nexus">
      <h2>Nexus · rede <small>experimental</small></h2>
      <div className="iq-stats">
        <div><b>{count(d=>d.state==='confirmada'||d.state==='estimada')}</b><small>presentes agora</small></div>
        <div><b>{home.length}</b><small>equipamentos conhecidos</small></div>
        <div><b>{count(d=>d.trust==='unknown')}</b><small>por classificar</small></div>
        <div><b>{count(d=>d.private)}</b><small>com MAC privado</small></div>
      </div>
      <div className="nx-tools">
        <label>Procurar <input value={text} onChange={e=>setText(e.target.value)} placeholder="nome, IP ou fabricante"/></label>
        <div role="group" aria-label="Filtrar">{filters.map(f=><button key={f} aria-pressed={f===filter} onClick={()=>setFilter(f)}>{f}</button>)}</div>
      </div>
      <div className="nx-tools">
        <label>Estado <select value={state} onChange={e=>setState(e.target.value)}><option value="">todos</option><option value="ligado">ligados agora</option><option value="desligado">sem prova recente</option></select></label>
        <label>Visto por <select value={from} onChange={e=>setFrom(e.target.value)}><option value="">qualquer fonte</option>{[['vizinhos','servidor'],['router','router'],['tailscale','Tailscale'],['mqtt','MQTT']].map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
        <label>Tipo <select value={type} onChange={e=>setType(e.target.value)}><option value="">todos</option>{Object.entries(TYPES).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
      </div>
      <NexusMap devices={view.devices} services={services} selected={selected} select={select} shown={shown} visible={visible}>
        {device&&<DevicePanel key={device.id+'-'+device.revision} device={device} hosts={home} open={select} update={update} close={()=>select(null)}/>}
      </NexusMap>
    </section>
    {!!view.duplicates.length&&<section className="access-panel nexus">
      <h2>Podem ser o mesmo equipamento</h2>
      <ul className="nx-also nx-same">{view.duplicates.map(x=><li key={x.from}><span><strong>{label(x.from)}</strong> e <strong>{label(x.to)}</strong><small>{x.why}</small></span>
        <button type="button" onClick={()=>join(x.from,x.to)}>Juntar</button></li>)}</ul>
      {message&&<p role="status">{message}</p>}
      <small>Só junta se carregares. Podes separar no painel do equipamento.</small>
    </section>}
    <section className="access-panel nexus">
      <h2>Nexus · inventário</h2>
      <p>{coverage?<><strong>{coverage.seen} de {coverage.total}</strong> equipamentos do router observados nas últimas 24 h. Lista importada em {time(coverage.at)}.</>:
        'Podem existir equipamentos que não respondem ao servidor.'}</p>
      {!!coverage?.missing.length&&<details><summary>{coverage.missing.length} da lista do router sem sinal há mais de 24 h</summary>
        <ul className="nx-why">{coverage.missing.map(m=><li key={m.id}><button className="nx-pick" onClick={()=>show(m.id)}>{m.name}</button> · {m.seen?'última prova em '+time(m.seen):'nunca observado'}</li>)}</ul></details>}
      <ul className="nx-sources" aria-label="Fontes">{view.sources.map(s=><li key={s.source} className={s.fresh?'':'nx-late'}>
        {s.source} <span>{s.fresh?'atual':s.ok?'antigo, '+time(s.ok):'sem dados'}</span></li>)}</ul>
      {(Object.keys(kinds) as (keyof typeof kinds)[]).map(kind=>{
        const list=view.devices.filter(d=>d.kind===kind&&shown.has(d.id)).sort((a,b)=>order.indexOf(a.state)-order.indexOf(b.state)||(b.seen??0)-(a.seen??0));
        return !!list.length&&<div className="nx-group" key={kind}><h3>{kinds[kind]} <small>{list.length}</small></h3>
          <ul className="nexus-list">{list.map(d=><Row key={d.id} d={d} on={d.id===selected} pick={()=>show(d.id)}/>)}</ul></div>;
      })}
      <small>Confirmada: prova há menos de 5 min, ou de 10 min no Pi-hole. Estimada: há menos de 30 min. Sem prova recente não significa desligado.</small>
    </section>
    <Presence counts={view.counts} devices={home}/>
    <Timeline events={view.events} devices={view.devices}/>
  </>;
}
