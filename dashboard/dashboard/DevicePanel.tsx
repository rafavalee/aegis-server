import {useState} from 'react';
import {kindName,states,time,title,trusts,type Device,type Trust,type View} from './nexus-view';

// Os IPv6 mudam com frequência e enchem o painel: basta saber quantos são.
function addresses(ips:string[]){
  const v4=ips.filter(i=>!i.includes(':')),v6=ips.length-v4.length;
  return [...v4,...(v6?[v6+' IPv6']:[])].join(' · ')||'nenhum nas últimas 24 h';
}

export default function DevicePanel({device:d,hosts,open,update,close}:{device:Device;hosts:Device[];open:(id:number)=>void;update:(v:View)=>void;close:()=>void}){
  const [name,setName]=useState(d.name&&d.name!==d.autoName?d.name:'');
  const [trust,setTrust]=useState<Trust>(d.trust);
  const [track,setTrack]=useState(d.track);
  const [alert,setAlert]=useState(d.alert);
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(false);
  const [same,setSame]=useState(d.same);
  async function send(id:number,body:object){
    setBusy(true);setMessage('');
    try{
      const r=await fetch('/api/nexus/dispositivos/'+id,{method:'POST',headers:{'Content-Type':'application/json','X-Aegis-Action':'nexus'},
        body:JSON.stringify(body),signal:AbortSignal.timeout(8000)});
      if(r.ok){update(await r.json());setBusy(false);return true;}
      setMessage(r.status===409?'Este equipamento foi alterado noutra janela. Fecha o painel e abre-o outra vez.':'Não foi possível guardar.');
    }catch{setMessage('Não foi possível guardar.');}
    setBusy(false);
    return false;
  }
  async function save(event:React.FormEvent){
    event.preventDefault();
    if(await send(d.id,{revision:d.revision,name,trust,track,same,alert})&&same!==null)open(same);
  }
  const split=(a:Device)=>send(a.id,{revision:a.revision,name:a.name&&a.name!==a.autoName?a.name:'',trust:a.trust,track:a.track,same:null});
  const now=Math.floor(Date.now()/3600000),hours=new Map(d.hours??[]);
  const rows:[string,string][]=[['Endereço',addresses(d.ips)],
    ['MAC',d.end?'··:··:··:··:··:'+d.end+(d.private?' (privado)':''):'não se aplica'],
    ['Fabricante',d.vendor??'não identificado'],['Ligação',d.link??'não observada'],
    ['Primeira vez',time(d.first)],['Última prova',d.seen?time(d.seen):'nenhuma']];
  return <aside className="nx-panel" aria-label={'Detalhes de '+title(d)}>
    <button type="button" className="nx-close" onClick={close}>Fechar</button>
    <small className={'nx-state nx-'+d.state}>{states[d.state]}</small>
    <h3>{title(d)}</h3>
    <dl>{rows.map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
    {d.hours&&<><div className="nx-hours" role="img" aria-label="Presença por hora nas últimas 24 horas">
      {Array.from({length:24},(_,i)=>{const v=hours.get(now-23+i);return <span key={i} className={v===undefined?'':v>0?'on':'off'} style={v?{opacity:0.35+0.65*v}:undefined}/>;})}</div>
      <small>Últimas 24 horas. Vazio: sem recolha.</small></>}
    {!!d.also.length&&<ul className="nx-also">{d.also.map(a=><li key={a.id}><span><strong>{kindName[a.kind]}</strong> {title(a)} · {states[a.state].toLowerCase()}</span>
      <button type="button" disabled={busy} onClick={()=>split(a)}>Separar</button></li>)}</ul>}
    <form onSubmit={save}>
      <label>Nome <input value={name} maxLength={60} placeholder={d.autoName??'Dá-lhe um nome'} onChange={e=>setName(e.target.value)}/></label>
      {d.kind!=='fisico'&&<label>É o mesmo que <select value={same??''} onChange={e=>setSame(e.target.value?Number(e.target.value):null)}>
        <option value="">nenhum, manter separado</option>{hosts.map(h=><option key={h.id} value={h.id}>{title(h)}{h.ips[0]?' · '+h.ips[0]:''}</option>)}</select></label>}
      <div role="group" aria-label="Confiança" className="nx-trust">{(Object.keys(trusts) as Trust[]).map(t=>
        <button type="button" key={t} aria-pressed={t===trust} onClick={()=>setTrust(t)}>{trusts[t]}</button>)}</div>
      <label className="nx-check"><input type="checkbox" checked={track} onChange={e=>setTrack(e.target.checked)}/> Guardar quando entra e sai, durante 7 dias</label>
      {d.kind==='fisico'&&<label className="nx-check"><input type="checkbox" checked={alert} onChange={e=>setAlert(e.target.checked)}/> Avisar no Shield se deixar de responder mais de 1 hora</label>}
      {track&&!d.track&&<small>Os horários de um telemóvel mostram a rotina de uma pessoa. Liga isto só nos teus equipamentos ou com o acordo do dono.</small>}
      <button className="nx-save" disabled={busy}>{busy?'A guardar…':'Guardar'}</button>
      {message&&<p role="status">{message}</p>}
    </form>
  </aside>;
}
