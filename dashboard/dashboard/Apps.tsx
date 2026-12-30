import {useEffect,useState} from 'react';
import {TUNNEL} from './site.mjs';

type App={id:string;name:string;detail:string;url:string;local:boolean;state:'up'|'running'|'down'|'unknown';share:number|null;favourite:boolean};
type Data={fixed?:boolean;revision:number;apps:App[]};
const words={up:'A responder',running:'Container a correr',down:'Em baixo',unknown:'Sem leitura atual'};
const share=new Intl.NumberFormat('pt-PT',{style:'percent',minimumFractionDigits:1,maximumFractionDigits:2});
const plain=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();

// V16: ponto de entrada para as aplicações. Não abre portas: as de administração seguem por SSH.
export default function Apps(){
  const [data,set]=useState<Data|null>();
  const [query,setQuery]=useState('');
  const [message,say]=useState('');
  useEffect(()=>{
    const controller=new AbortController();
    let timer:number;
    async function refresh(){
      try{const r=await fetch('/api/portal',{signal:controller.signal});set(r.ok?await r.json():null);}
      catch{if(!controller.signal.aborted)set(null);}
      if(!controller.signal.aborted)timer=window.setTimeout(refresh,60000);
    }
    refresh();
    return ()=>{controller.abort();window.clearTimeout(timer);};
  },[]);
  async function save(apps:App[]){
    say('');
    try{
      const r=await fetch('/api/portal',{method:'POST',headers:{'Content-Type':'application/json','X-Aegis-Action':'portal'},signal:AbortSignal.timeout(8000),
        body:JSON.stringify({revision:data!.revision,order:apps.map(a=>a.id),favourites:apps.filter(a=>a.favourite).map(a=>a.id)})});
      if(!r.ok)return say(r.status===409?'Mudou noutra janela. Recarrega a página.':'Não foi possível guardar.');
      set(await r.json());
    }catch{say('Não foi possível guardar.');}
  }
  if(!data)return <section className="access-panel"><h2>Aplicações</h2><p role="status">{data===null?'Portal indisponível.':'A consultar…'}</p></section>;
  const list=data.apps,shown=list.filter(a=>plain(a.name+' '+a.detail).includes(plain(query.trim())));
  // Só troca com um vizinho do mesmo grupo: os favoritos ficam sempre em cima.
  const move=(a:App,by:number)=>{const i=list.indexOf(a),j=i+by;if(list[j]?.favourite!==a.favourite)return;const next=[...list];[next[i],next[j]]=[next[j],next[i]];save(next);};
  const can=(a:App,by:number)=>!query&&list[list.indexOf(a)+by]?.favourite===a.favourite;
  return <section className="access-panel nexus">
    <h2>Aplicações</h2>
    <div className="nx-tools"><label>Procurar <input type="search" value={query} onChange={e=>setQuery(e.target.value)}/></label></div>
    <ul className="portal">{shown.map(a=><li key={a.id}>
      {data.fixed?<span/>:<button type="button" className="pt-star" aria-pressed={a.favourite} aria-label={'Favorito: '+a.name} onClick={()=>save(list.map(x=>x===a?{...x,favourite:!x.favourite}:x))}>{a.favourite?'★':'☆'}</button>}
      <span><a href={a.url==='nextcloud'?'https://'+location.hostname:a.url.startsWith(':')?'https://'+location.hostname+a.url:a.url} target="_blank" rel="noreferrer">{a.name} ↗</a><small>{a.detail}{a.local&&' · pelo túnel SSH'}</small></span>
      <span className={'pt-'+a.state}>{words[a.state]}{a.share!==null&&<small>{share.format(a.share)} em 30 dias</small>}</span>
      {!data.fixed&&<span className="pt-move"><button type="button" disabled={!can(a,-1)} aria-label={'Subir '+a.name} onClick={()=>move(a,-1)}>↑</button><button type="button" disabled={!can(a,1)} aria-label={'Descer '+a.name} onClick={()=>move(a,1)}>↓</button></span>}
    </li>)}</ul>
    {!shown.length&&<p>Nenhuma aplicação com esse nome.</p>}
    {message&&<p role="status">{message}</p>}
    <p>Pi-hole e Portainer só respondem no próprio servidor. No computador, abre o túnel e mantém o terminal aberto:</p>
    <code>{TUNNEL}</code>
    <small>Um container a correr não prova que a aplicação responde. Cada aplicação mantém o seu próprio login.</small>
  </section>;
}
