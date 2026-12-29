import {useEffect,useState} from 'react';
import {layout} from './netmap.mjs';

type Node={key:string;group:string;label:string;up:boolean|null;x:number;y:number;side?:boolean};

export default function NetMap(){
  const [nodes,set]=useState<Node[]>();
  useEffect(()=>{
    const controller=new AbortController();
    let timer:number;
    const get=async(url:string)=>{
      try{const r=await fetch(url,{signal:controller.signal});return r.ok?await r.json():null;}catch{return null;}
    };
    async function refresh(){
      const [shield,lan,room]=await Promise.all([get('/api/shield/incidents'),get('/api/nexus/rede'),get('/api/atmosphere/24h')]);
      if(controller.signal.aborted)return;
      const containers=shield?.docker?.current?.items??[];
      set(layout({tail:shield?.nexus?.devices,lan:lan?.devices,room:room?.status?.state,
        services:containers.map((c:{name:string})=>({name:c.name,up:Date.now()/1000-(shield?.docker?.current?.at??0)<180?true:null}))}));
      timer=window.setTimeout(refresh,60000);
    }
    refresh();
    return ()=>{controller.abort();window.clearTimeout(timer);};
  },[]);
  return <section className="access-panel nexus">
    <h2>Nexus · mapa <small>experimental</small></h2>
    {!nodes&&<p>A desenhar a rede…</p>}
    {nodes&&<svg className="netmap" viewBox="0 0 900 540" role="img" aria-label="Mapa dos dispositivos e serviços ligados ao aegis-server">
      {nodes.map(n=><line key={'e'+n.key} x1="450" y1="270" x2={n.x} y2={n.y} className={n.up?'up':''}/>)}
      <g><circle cx="450" cy="270" r="34" className="hub"/><text x="450" y="322">aegis-server</text></g>
      {nodes.map(n=><g key={n.key}><title>{n.group+' · '+(n.up===null?'estado desconhecido':n.up?'ativo':'inativo')}</title>
        <circle cx={n.x} cy={n.y} r="11" className={n.up?'up':''}/><text x={n.side?n.x+20:n.x} y={n.side?n.y+4:n.y+28} className={n.side?'side':''}>{n.label}</text></g>)}
    </svg>}
    <small>Cheio: ativo. Vazio: inativo ou sem informação. As linhas mostram o que o servidor observa, não a cablagem.</small>
  </section>;
}
