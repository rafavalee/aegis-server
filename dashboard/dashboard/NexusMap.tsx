import {useEffect,useRef,useState,type PointerEvent,type ReactNode} from 'react';
import {place,type Spot} from './netmap.mjs';
import {states,title,type Device,type Service} from './nexus-view';

type Point={x:number;y:number};
const saved='aegis-nexus-map-2',phone='(max-width: 700px)';
// O código no fim distingue pares com o mesmo nome: corta-se antes dele.
function short(name:string){
  if(name.length<=16)return name;
  const code=/ · [0-9A-F]{4}$/.exec(name)?.[0]??'';
  return name.slice(0,15-code.length)+'…'+code;
}
const home={x:0,y:0,zoom:1};
function restore(tall:boolean):Record<string,Point>{
  try{
    const raw=JSON.parse(localStorage.getItem(saved+(tall?'-tall':''))??'{}');
    return Object.fromEntries(Object.entries(raw as Record<string,Point>).filter(([,p])=>Number.isFinite(p?.x)&&Number.isFinite(p?.y)));
  }catch{return {};}
}

export default function NexusMap({devices,services,selected,select,shown,visible,children}:{devices:Device[];services:Service[];selected:number|null;
  select:(id:number|null)=>void;shown:Set<number>;visible:(service:string)=>boolean;children:ReactNode}){
  const [camera,setCamera]=useState(home);
  const [tall,setTall]=useState(()=>matchMedia(phone).matches);
  const [moved,setMoved]=useState(()=>restore(tall));
  const [full,setFull]=useState(false);
  const frame=useRef<HTMLDivElement>(null),svg=useRef<SVGSVGElement>(null);
  const drag=useRef<{key:string|null;start:Point;origin:Point;active:boolean}|null>(null);
  useEffect(()=>{
    const change=()=>setFull(document.fullscreenElement===frame.current);
    document.addEventListener('fullscreenchange',change);
    return ()=>document.removeEventListener('fullscreenchange',change);
  },[]);
  useEffect(()=>{
    const media=matchMedia(phone),change=()=>{setTall(media.matches);setMoved(restore(media.matches));setCamera(home);};
    media.addEventListener('change',change);
    return ()=>media.removeEventListener('change',change);
  },[]);
  function keep(next:Record<string,Point>){
    setMoved(next);
    try{localStorage.setItem(saved+(tall?'-tall':''),JSON.stringify(next));}catch{}
  }
  const byId=new Map(devices.map(d=>[d.id,d]));
  const {nodes,links,hidden,size:canvas}=place({devices,services,tall});
  const at=new Map(nodes.map(n=>[n.key,{...n,...moved[n.key]}]));
  const width=canvas.width/camera.zoom,height=canvas.height/camera.zoom;
  // Mantém o mapa sempre dentro da janela.
  const clamp=(x:number,y:number,zoom:number)=>({zoom,x:Math.min(Math.max(x,0),canvas.width-canvas.width/zoom),y:Math.min(Math.max(y,0),canvas.height-canvas.height/zoom)});
  function zoom(factor:number){
    const next=Math.min(4,Math.max(1,camera.zoom*factor));
    setCamera(clamp(camera.x+width/2-canvas.width/next/2,camera.y+height/2-canvas.height/next/2,next));
  }
  const point=(e:PointerEvent):Point=>{
    const m=svg.current!.getScreenCTM()!.inverse(),p=new DOMPoint(e.clientX,e.clientY).matrixTransform(m);
    return {x:p.x,y:p.y};
  };
  function down(e:PointerEvent,node:Spot|null){
    if(e.button)return;
    e.stopPropagation();
    // No telemóvel, o dedo desliza a página: arrastar fica para o rato e para o ecrã inteiro.
    if(e.pointerType==='touch'&&!full)return;
    const p=point(e);
    drag.current={key:node?.key??null,start:p,origin:node?{x:node.x,y:node.y}:{x:camera.x,y:camera.y},active:false};
    svg.current!.setPointerCapture(e.pointerId);
  }
  function move(e:PointerEvent){
    const d=drag.current;
    if(!d)return;
    const p=point(e),dx=p.x-d.start.x,dy=p.y-d.start.y;
    if(!d.active&&Math.hypot(dx,dy)<5)return;
    d.active=true;
    if(d.key)setMoved({...moved,[d.key]:{x:Math.round(Math.min(canvas.width-20,Math.max(20,d.origin.x+dx))),y:Math.round(Math.min(canvas.height-40,Math.max(20,d.origin.y+dy)))}});
    // O deslocamento muda a própria origem das coordenadas: soma-se à posição atual da câmara.
    else setCamera(clamp(camera.x-dx,camera.y-dy,camera.zoom));
  }
  function up(){
    const d=drag.current;
    drag.current=null;
    if(!d)return;
    if(d.active){if(d.key)keep(moved);return;}
    const id=d.key?at.get(d.key)?.device:null;
    if(id!=null)select(id);
  }
  const isFaded=(n:Spot)=>{
    const d=n.device===null?undefined:byId.get(n.device);
    return d?!shown.has(d.id):n.side===true&&!visible(n.label??'');
  };
  return <div className="nx-frame" ref={frame}>
    <div className="nx-map">
      <div className="nx-zoom">
        <button onClick={()=>zoom(1.4)} aria-label="Aproximar">+</button>
        <button onClick={()=>zoom(1/1.4)} aria-label="Afastar">−</button>
        <button onClick={()=>{setCamera(home);keep({});}}>Repor</button>
        <button onClick={()=>(full?document.exitFullscreen():frame.current!.requestFullscreen?.())?.catch(()=>{})}>{full?'Sair do ecrã inteiro':'Ecrã inteiro'}</button>
      </div>
      <div className="nx-scroll"><svg ref={svg} className={tall?'nx-svg nx-tall':'nx-svg'} viewBox={[camera.x,camera.y,width,height].join(' ')} role="group" aria-label="Mapa da rede"
        style={full?{touchAction:'none'}:undefined} onPointerDown={e=>down(e,null)} onPointerMove={move} onPointerUp={up} onPointerCancel={()=>{drag.current=null;}}>
        {links.map(([a,b,kind])=>{
          const p=at.get(a)!,q=at.get(b)!,d=byId.get(q.device??-1),alive=d?d.state:q.up?'confirmada':'antiga';
          return <line key={a+b} x1={p.x} y1={p.y} x2={q.x} y2={q.y} className={kind+' nx-'+alive+(isFaded(q)?' nx-faded':'')}/>;
        })}
        {[...at.values()].map(n=>{
          const d=n.device===null?undefined:byId.get(n.device);
          const name=n.label??(d?title(d):n.key==='router'?'Router':'aegis-server');
          const state=d?states[d.state]:n.up?'Ativo':'Sem informação';
          const className=['nx-node','nx-'+(d?.state??(n.up?'confirmada':'antiga')),d?.trust==='unknown'?'nx-ask':'',isFaded(n)?'nx-faded':'',d&&d.id===selected?'nx-on':'',n.key==='server'?'nx-hub':''].join(' ');
          return <g key={n.key} className={className} onPointerDown={e=>down(e,n)}
            {...(d?{role:'button',tabIndex:0,'aria-label':[(n.side&&!d?name:short(name))!==name?short(name):'',name,n.side?'':d.ips.find(i=>!i.includes(':'))??'',state].filter(Boolean).join(', '),'aria-pressed':d.id===selected,
              onClick:()=>{if(!drag.current)select(d.id);},
              onKeyDown:(e:React.KeyboardEvent)=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();select(d.id);}}}:{})}>
            <title>{name+' · '+state}</title>
            <circle cx={n.x} cy={n.y} r={Math.max(n.size,22)} className="nx-hit"/>
            <circle cx={n.x} cy={n.y} r={n.size}/>
            <text x={n.side?n.x+16:n.x} y={n.side?n.y+6:n.y+n.size+20} className={n.side?'side':''}>{n.side&&!d?name:short(name)}</text>
            {d?.ips[0]&&!n.side&&<text x={n.x} y={n.y+n.size+38} className="nx-ip">{d.ips.find(i=>!i.includes(':'))??''}</text>}
          </g>;
        })}
      </svg></div>
      <ul className="nx-legend">
        <li><i className="full"/>presença confirmada</li><li><i className="hollow"/>estimada ou sem prova</li><li><i className="ask"/>por classificar</li>
        <li><i className="dots"/>relação lógica</li><li>A posição não indica cablagem nem tráfego.</li>{hidden>0&&<li>{hidden} fora do mapa, ver a lista.</li>}
      </ul>
    </div>
    {children}
  </div>;
}
