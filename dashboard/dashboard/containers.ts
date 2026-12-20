import type {Finding} from './shield.ts';
export type Item={name:string; privileged:boolean; socket:boolean; readonly:boolean; network:string; user:string; restart:string};
export type Inventory={at:number;items:Item[]};
export type History={current?:Inventory;changes:{at:number;name:string;detail:string}[]};
export function inventory(value:unknown,now:number,prior:History={changes:[]}){
  const v=value as Inventory;
  const findings:Finding[]=[];
  const old=prior.current;
  if(!v || !Number.isSafeInteger(v.at)||v.at<=0||v.at< (old?.at??0)||v.at>now+5||now-v.at>180||
    !Array.isArray(v.items)||!v.items.length||v.items.length>128||
    !v.items.every(x=>x && typeof x.name==='string' && /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,159}$/.test(x.name)
      && [x.socket,x.privileged,x.readonly].every(b=>typeof b==='boolean')
      && ['host','none','other'].includes(x.network)&&['default','custom','root'].includes(x.user)
      && ['no','always','unless-stopped','on-failure'].includes(x.restart))||
    new Set(v.items.map(x=>x.name)).size!==v.items.length){
    findings.push({id:'docker.unknown',level:'unknown',title:'Inventário Docker por confirmar',action:'Verifica o temporizador de recolha no ASUS.'});
    return {history:prior,findings,stamp:0};
  }
  const current:Inventory={at:v.at,items:v.items.map(({name,socket,privileged,readonly,network,user,restart})=>
    ({name,socket,privileged,readonly,network,user,restart}))};
  const changes=prior.changes.slice();
  for(const x of current.items){
    const was=old?.items.find(i=>i.name===x.name);
    if(old && current.at>old.at){
      const detail=was?(['privileged','socket','readonly','network','user','restart'] as const)
        .filter(k=>was[k]!==x[k]).map(k=>k+' '+was[k]+' → '+x[k]).join(', '):'Entrou no inventário';
      if(detail)changes.unshift({at:v.at,name:x.name,detail});
    }
    if(x.privileged)findings.push({id:'docker.privileged.'+x.name,level:'urgent',title:x.name+' · Modo privilegiado',action:'Rever a necessidade de privilégios na configuração.'});
    if(x.socket)findings.push({id:'docker.socket.'+x.name,level:'review',title:x.name+' · Socket Docker montado',action:'Confirmar a finalidade desta montagem. Pode ser intencional no Portainer.'});
  }
  if(old && current.at>old.at)for(const x of old.items)if(!current.items.some(i=>i.name===x.name))
    changes.unshift({at:v.at,name:x.name,detail:'Saiu do inventário'});
  return {history:{current,changes:changes.slice(0,50)},findings,stamp:v.at};
}
