// V14 Nexus: posições do mapa. Função pura, sem DOM.
export function layout({tail=[],lan=[],room,services=[]}){
  const nodes=[];
  const ring=(items,from,to)=>items.forEach((item,i)=>{
    const angle=(from+(to-from)*(i+0.5)/items.length)*Math.PI/180;
    nodes.push({...item,x:Math.round(450+320*Math.cos(angle)),y:Math.round(270+190*Math.sin(angle))});
  });
  // Os serviços têm nomes longos: ficam em coluna, com o nome ao lado, para não se sobreporem.
  const column=services.slice(0,14);
  column.forEach((s,i)=>nodes.push({key:'s'+s.name,group:'Serviço',up:s.up,side:true,
    label:/^aegis-(release|preview)-/.test(s.name)?'aegis-dashboard':s.name.slice(0,34),
    x:640,y:Math.round(20+500*(i+0.5)/column.length)}));
  ring(tail.slice(0,8).map(d=>({key:'t'+d.ref,group:'Tailnet',label:(d.host||'Dispositivo')+' · '+d.ref.slice(-4).toUpperCase(),up:d.online})),150,270);
  ring([...(room?[{key:'room',group:'Sensor',label:'ESP32 · quarto',up:room==='online'}]:[]),
    ...lan.slice(0,7).map(d=>({key:'l'+d.ref,group:'Rede local',label:d.name||d.ip,up:d.active}))],65,148);
  return nodes;
}

// Nomes do Compose: projeto-serviço-1. Tira o número e o nome repetido.
export function serviceName(name){
  if(/^aegis-(release|preview)-/.test(name))return 'aegis-dashboard';
  const parts=name.replace(/-1$/,'').split('-');
  const short=parts.filter((p,i)=>p!==parts[i-1]).join('-');
  return short.length>26?short.slice(0,25)+'…':short;
}
// V14.2: router ao centro da casa, servidor como ponto de observação, relações lógicas à direita.
export const canvas={width:1160,height:680};
// Até 18 equipamentos cabem em dois arcos à esquerda do router, com espaço para o nome e o endereço de cada um.
function arcs(n){
  const outer=n<=9?n:Math.ceil(n*0.6),inner=n-outer;
  const arc=(count,shift)=>Array.from({length:count},(_,i)=>{
    const y=count===1?335:50+570*i/(count-1);
    return {x:Math.round(90+110*((y-335)/285)**2+shift),y:Math.round(y)};
  });
  return [...arc(outer,0),...arc(inner,150)];
}
export function place({devices=[],services=[],tall=false}){
  if(tall)return portrait(devices,services);
  const router=devices.find(d=>d.role==='router'),server=devices.find(d=>d.role==='servidor');
  const nodes=[{key:'router',group:'casa',x:360,y:340,size:20,device:router?.id??null},
    {key:'server',group:'casa',x:690,y:340,size:26,device:server?.id??null}];
  const links=[];
  const home=devices.filter(d=>d.kind==='fisico'&&!d.role).slice(0,40);
  const seats=home.length<=18?arcs(home.length):null;
  home.forEach((d,i)=>{
    const angle=(56+248*(home.length===1?0.5:i/(home.length-1)))*Math.PI/180;
    const reach=home.length>11?[1,0.72,0.46][i%(home.length>24?3:2)]:1;
    nodes.push({key:'d'+d.id,group:'casa',...(seats?.[i]??{x:Math.round(360+270*reach*Math.cos(angle)),y:Math.round(330+260*reach*Math.sin(angle))}),size:11,device:d.id});
    links.push(['router','d'+d.id,'casa']);
    if(d.also?.length)links.push(['server','d'+d.id,'logica']);
  });
  links.push(['router','server','casa']);
  devices.filter(d=>d.kind==='sensor').slice(0,4).forEach((d,i)=>{
    nodes.push({key:'d'+d.id,group:'casa',x:690+i*110,y:520,size:11,device:d.id});links.push(['server','d'+d.id,'logica']);
  });
  devices.filter(d=>d.kind==='tailnet').slice(0,8).forEach((d,i)=>{
    nodes.push({key:'d'+d.id,group:'externo',x:650+(i%2)*170,y:45+Math.floor(i/2)*55,size:11,device:d.id});links.push(['server','d'+d.id,'logica']);
  });
  const column=services.slice(0,20);
  column.forEach((s,i)=>{
    nodes.push({key:'s'+s.name,group:'serviços',x:925,y:Math.round(30+620*(i+0.5)/column.length),size:7,side:true,up:s.up,device:null,
      label:serviceName(s.name)});
    links.push(['server','s'+s.name,'logica']);
  });
  return {nodes,links,size:canvas,hidden:devices.filter(d=>d.kind==='fisico'&&!d.role).length-home.length+services.length-column.length};
}
// No telemóvel: a casa em cima, o servidor no meio e duas listas por baixo, sem deslizar para o lado.
function portrait(devices,services){
  const id=role=>devices.find(d=>d.role===role)?.id??null,logical=key=>links.push(['server',key,'logica']);
  const nodes=[{key:'router',group:'casa',x:280,y:310,size:20,device:id('router')},{key:'server',group:'casa',x:280,y:670,size:26,device:id('servidor')}];
  const links=[['router','server','casa']],all=devices.filter(d=>d.kind==='fisico'&&!d.role),home=all.slice(0,24);
  home.forEach((d,i)=>{
    const angle=(130+280*(home.length===1?0.5:i/(home.length-1)))*Math.PI/180,reach=home.length>8?[1,0.62][i%2]:1;
    nodes.push({key:'d'+d.id,group:'casa',x:Math.round(280+200*reach*Math.cos(angle)),y:Math.round(300+255*reach*Math.sin(angle)),size:11,device:d.id});
    links.push(['router','d'+d.id,'casa']);
    if(d.also?.length)logical('d'+d.id);
  });
  devices.filter(d=>d.kind==='sensor').slice(0,2).forEach((d,i)=>{nodes.push({key:'d'+d.id,group:'casa',x:i?470:90,y:670,size:11,device:d.id});logical('d'+d.id);});
  const top=780,step=34,tail=devices.filter(d=>d.kind==='tailnet').slice(0,8),column=services.slice(0,20);
  tail.forEach((d,i)=>{nodes.push({key:'d'+d.id,group:'externo',x:30,y:top+i*step,size:9,side:true,device:d.id});logical('d'+d.id);});
  column.forEach((s,i)=>{nodes.push({key:'s'+s.name,group:'serviços',x:290,y:top+i*step,size:7,side:true,up:s.up,device:null,label:serviceName(s.name)});logical('s'+s.name);});
  return {nodes,links,size:{width:560,height:top+Math.max(tail.length,column.length,1)*step},hidden:all.length-home.length+services.length-column.length};
}
