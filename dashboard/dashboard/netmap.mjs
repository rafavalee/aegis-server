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
