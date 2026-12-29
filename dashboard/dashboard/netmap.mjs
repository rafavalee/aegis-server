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
export function place({devices=[],services=[]}){
  const router=devices.find(d=>d.role==='router'),server=devices.find(d=>d.role==='servidor');
  const nodes=[{key:'router',group:'casa',x:360,y:340,size:20,device:router?.id??null},
    {key:'server',group:'casa',x:690,y:340,size:26,device:server?.id??null}];
  const links=[];
  const home=devices.filter(d=>d.kind==='fisico'&&!d.role).slice(0,40);
  home.forEach((d,i)=>{
    const angle=(56+248*(home.length===1?0.5:i/(home.length-1)))*Math.PI/180;
    const reach=home.length>11?[1,0.72,0.46][i%(home.length>24?3:2)]:1;
    nodes.push({key:'d'+d.id,group:'casa',x:Math.round(360+270*reach*Math.cos(angle)),y:Math.round(330+260*reach*Math.sin(angle)),size:11,device:d.id});
    links.push(['router','d'+d.id,'casa']);
    if(d.also?.length)links.push(['server','d'+d.id,'logica']);
  });
  links.push(['router','server','casa']);
  devices.filter(d=>d.kind==='sensor').slice(0,4).forEach((d,i)=>{
    nodes.push({key:'d'+d.id,group:'casa',x:690+i*110,y:520,size:11,device:d.id});links.push(['server','d'+d.id,'logica']);
  });
  devices.filter(d=>d.kind==='tailnet').slice(0,8).forEach((d,i)=>{
    nodes.push({key:'d'+d.id,group:'externo',x:540+(i%3)*145,y:45+Math.floor(i/3)*55,size:11,device:d.id});links.push(['server','d'+d.id,'logica']);
  });
  const column=services.slice(0,20);
  column.forEach((s,i)=>{
    nodes.push({key:'s'+s.name,group:'serviços',x:925,y:Math.round(30+620*(i+0.5)/column.length),size:7,side:true,up:s.up,device:null,
      label:serviceName(s.name)});
    links.push(['server','s'+s.name,'logica']);
  });
  return {nodes,links,hidden:devices.filter(d=>d.kind==='fisico'&&!d.role).length-home.length+services.length-column.length};
}
