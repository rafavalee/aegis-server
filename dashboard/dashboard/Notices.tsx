import {useEffect,useRef,useState} from 'react';
import type {View} from './Sovereign';
import Preferences from './Preferences';

type Item={at:number;view:View;text:string;level:'info'|'aviso'|'urgente'};
const time=(s:number)=>new Date(s*1000).toLocaleString('pt-PT',{dateStyle:'short',timeStyle:'short'});

export default function Notices({navigate}:{navigate:(v:View)=>void}){
  const [data,set]=useState<{now:number;seen:number;items:Item[]}>();
  const [options,setOptions]=useState(false);
  const dialog=useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    const controller=new AbortController();
    let timer:number;
    async function refresh(){
      try{const r=await fetch('/api/avisos',{signal:controller.signal});if(r.ok)set(await r.json());}catch{}
      if(!controller.signal.aborted)timer=window.setTimeout(refresh,60000);
    }
    refresh();
    return ()=>{controller.abort();window.clearTimeout(timer);};
  },[]);
  const fresh=data?.items.filter(i=>i.at>data.seen).length??0;
  async function seen(){
    if(!data)return;
    try{
      const r=await fetch('/api/avisos/vistos',{method:'POST',headers:{'Content-Type':'application/json','X-Aegis-Action':'avisos'},body:JSON.stringify({at:data.now})});
      if(r.ok)set({...data,seen:data.now});
    }catch{}
  }
  return <>
    <button type="button" className="command-trigger" onClick={()=>dialog.current?.showModal()}>Avisos{fresh>0&&<b className="nt-count">{fresh}</b>}</button>
    <dialog ref={dialog} className="command nt" aria-label="Central de avisos">
      <header><h2>Avisos</h2><div>{fresh>0&&<button type="button" onClick={seen}>Marcar como vistos</button>}
        <button type="button" aria-pressed={options} onClick={()=>setOptions(!options)}>Preferências</button>
        <button type="button" onClick={()=>dialog.current?.close()}>Fechar</button></div></header>
      {options&&<Preferences/>}
      {!data?.items.length&&<p>Sem avisos nos últimos 7 dias.</p>}
      <ul>{data?.items.map((i,n)=><li key={i.at+'-'+n} className={(i.at>data.seen?'nt-new ':'')+'nt-'+i.level}>
        <button type="button" onClick={()=>{navigate(i.view);dialog.current?.close();}}><span>{i.text}</span><time>{time(i.at)}</time></button></li>)}</ul>
    </dialog>
  </>;
}
