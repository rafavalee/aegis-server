import {useEffect,useState} from 'react';

type Window={id:number;start:number;finish:number;note:string};
type Data={revision:number;muted:string[];quiet:{from:number;to:number}|null;suspended:boolean;services:Record<string,string>;silent:string[];always:string[];off:string[];modules:Record<string,string>;planned:Window[];areas:Record<string,string>;maintenance:Window|null;windows:Window[];deliveries:{at:number;total:number}[]};
const time=(s:number)=>new Date(s*1000).toLocaleString('pt-PT',{dateStyle:'short',timeStyle:'short'});
const hours=Array.from({length:24},(_,h)=>h);

function Configuration(){
  const [message,say]=useState('');
  async function load(file?:File){
    if(!file)return;
    say('');
    try{
      if(file.size>30000)return say('Esse ficheiro não é uma configuração do AEGIS.');
      const r=await fetch('/api/configuracao',{method:'POST',headers:{'Content-Type':'application/json','X-Aegis-Action':'configuracao'},body:await file.text(),signal:AbortSignal.timeout(8000)});
      if(!r.ok)return say((await r.json().catch(()=>null))?.error??'Não foi possível importar. Nada mudou.');
      say('Importada. Fecha e volta a abrir para ver.');window.dispatchEvent(new Event('aegis-modules'));
    }catch{say('Não foi possível importar. Nada mudou.');}
  }
  return <section><h3>Configuração</h3>
    <div className="fl-actions"><a href="/api/configuracao" download>Exportar</a><label className="action-link">Importar<input type="file" accept="application/json,.json" onChange={e=>{load(e.target.files?.[0]);e.target.value='';}}/></label></div>
    {message&&<p role="status">{message}</p>}
    <small>Preferências, regras da Autonomy e aplicações, num ficheiro. Não leva palavras-passe, contas nem nomes de equipamentos. Importar substitui o que está agora.</small></section>;
}
export default function Preferences(){
  const [data,set]=useState<Data|null>();
  const [message,say]=useState('');
  const [minutes,setMinutes]=useState('60');
  const [note,setNote]=useState('');
  const [when,setWhen]=useState('');
  useEffect(()=>{
    const controller=new AbortController();
    fetch('/api/avisos/preferencias',{signal:controller.signal}).then(async r=>set(r.ok?await r.json():null)).catch(()=>{if(!controller.signal.aborted)set(null);});
    return ()=>controller.abort();
  },[]);
  async function send(path:string,body:object,done:string){
    say('');
    try{
      const r=await fetch('/api/avisos/'+path,{method:'POST',headers:{'Content-Type':'application/json','X-Aegis-Action':'avisos'},body:JSON.stringify(body),signal:AbortSignal.timeout(8000)});
      if(!r.ok)return say(r.status===409?'Mudou noutra janela. Fecha e volta a abrir.':'Não foi possível guardar.');
      set(await r.json());say(done);
    }catch{say('Não foi possível guardar.');}
  }
  if(!data)return <p role="status">{data===null?'Preferências indisponíveis.':'A consultar…'}</p>;
  const save=(change:Partial<Data>)=>send('preferencias',{revision:data.revision,muted:data.muted,quiet:data.quiet,suspended:data.suspended,off:data.off,services:data.silent,always:data.always,...change},'Guardado.');
  const m=data.maintenance;
  return <div className="pf">
    <section><h3>Manutenção</h3>
      {m?<><p>Em curso até {time(m.finish)}{m.note&&' · '+m.note}</p><button type="button" onClick={()=>send('manutencao',{stop:true},'Manutenção terminada.')}>Terminar agora</button></>:
        <form onSubmit={e=>{e.preventDefault();const start=when?Math.floor(new Date(when).getTime()/1000):undefined;send('manutencao',{minutes:Number(minutes),note,...(start?{start}:{})},start?'Manutenção marcada.':'Manutenção iniciada.');}}>
          <label>Quando, vazio para já <input type="datetime-local" value={when} onChange={e=>setWhen(e.target.value)}/></label>
          <label>Duração, minutos <input type="number" min={10} max={480} value={minutes} onChange={e=>setMinutes(e.target.value)}/></label>
          <label>O que vais fazer <input value={note} maxLength={100} onChange={e=>setNote(e.target.value)}/></label><button>{when?'Marcar':'Iniciar'}</button></form>}
      {!!data.planned.length&&<ul>{data.planned.map(w=><li key={w.id}>{time(w.start)}{w.note&&' · '+w.note} <button type="button" onClick={()=>send('manutencao',{cancel:w.id},'Desmarcada.')}>Desmarcar</button></li>)}</ul>}
      <small>Enquanto dura, o Telegram só recebe avisos urgentes e a Autonomy espera. Os incidentes continuam a ser registados, marcados como manutenção. Acaba sozinha.</small></section>
    <section><h3>Telegram</h3>
      <div className="pf-areas">{Object.entries(data.areas).map(([k,v])=><label key={k}>{v} <select value={data.muted.includes(k)?'nunca':data.always.includes(k)?'sempre':'normal'}
        onChange={e=>{const to=e.target.value,without=(list:string[])=>list.filter(x=>x!==k);save({muted:to==='nunca'?[...without(data.muted),k]:without(data.muted),always:to==='sempre'?[...without(data.always),k]:without(data.always)});}}>
        <option value="sempre">Prioridade</option><option value="normal">Normal</option><option value="nunca">Silenciada</option></select></label>)}</div>
      <small>Com prioridade, os avisos dessa área chegam mesmo nas horas de silêncio.</small>
      <details><summary>Escolher por serviço{data.silent.length?' · '+data.silent.length+(data.silent.length===1?' silenciado':' silenciados'):''}</summary>
        <small>Tira o visto a um serviço para o silenciar.</small>
        <div className="pf-areas">{[...new Set([...Object.keys(data.services),...data.silent])].map(k=><label key={k} className="nx-check"><input type="checkbox" checked={!data.silent.includes(k)}
          onChange={e=>save({services:e.target.checked?data.silent.filter(x=>x!==k):[...data.silent,k]} as never)}/> {data.services[k]??k.slice(k.indexOf(':')+1)+' (já não existe)'}</label>)}</div></details>
      <label className="nx-check"><input type="checkbox" checked={data.quiet!==null} onChange={e=>save({quiet:e.target.checked?{from:23,to:8}:null})}/> Horas de silêncio</label>
      {data.quiet&&<div className="pf-hours"><label>Das <select value={data.quiet.from} onChange={e=>save({quiet:{...data.quiet!,from:+e.target.value}})}>{hours.map(h=><option key={h} value={h} disabled={h===data.quiet!.to}>{h} h</option>)}</select></label>
        <label>às <select value={data.quiet.to} onChange={e=>save({quiet:{...data.quiet!,to:+e.target.value}})}>{hours.map(h=><option key={h} value={h} disabled={h===data.quiet!.from}>{h} h</option>)}</select></label></div>}
      <small>Os avisos urgentes e o resumo diário passam sempre. Um aviso retido é enviado no fim do silêncio, se ainda estiver ativo.</small></section>
    <section><h3>Autonomy</h3>
      <label className="nx-check"><input type="checkbox" checked={data.suspended} onChange={e=>save({suspended:e.target.checked})}/> Suspender todas as regras</label></section>
    <section><h3>Módulos</h3>
      <div className="pf-areas">{Object.entries(data.modules).map(([k,v])=><label key={k} className="nx-check"><input type="checkbox" checked={!data.off.includes(k)}
        onChange={e=>save({off:e.target.checked?data.off.filter(x=>x!==k):[...data.off,k]}).then(()=>window.dispatchEvent(new Event('aegis-modules')))}/> {v}</label>)}</div>
      <small>Um módulo desligado sai do menu e deixa de responder. Os dados e os coletores ficam como estão.</small></section>
    <Configuration/>
    <section><h3>Entregas no Telegram</h3>
      {data.deliveries.length?<ul>{data.deliveries.slice(0,8).map(d=><li key={d.at}>{time(d.at)}</li>)}</ul>:<p>Ainda sem entregas desde que este registo existe.</p>}
      <small>Hora em que o Telegram aceitou cada mensagem. Não prova que foi lida.</small></section>
    {message&&<p role="status">{message}</p>}
  </div>;
}
