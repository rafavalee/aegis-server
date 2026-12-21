import {writeFileSync,renameSync,readFileSync} from 'node:fs';

export function feed(view){
  const yesterday=(Math.floor(view.at/86400)-1)*86400;
  const prior=view.days?.find(d=>d.day===yesterday);
  return {at:view.at,
    incomplete:view.checks?.filter(c=>!c.ok&&c.key!=='relay').map(c=>c.key),
    summary:prior?{day:prior.day,opened:prior.opened,closed:prior.closed,urgent:prior.urgent,
      peak:prior.peak,slots:prior.slots,gaps:prior.gaps}:null,
    rows:view.rows.map(({uid,state,id,level,first,resolved})=>({uid,state,id,level,first,resolved})),
    changes:(view.docker?.changes??[]).map(({at,name,detail})=>({
      at,name,kind:detail==='Entrou no inventário'?'added':detail==='Saiu do inventário'?'removed':'changed'
    }))};
}
export function publish(view){
  if(process.env.AEGIS_PORT!=='8110'||!view)return;
  const file='/history/notify.json';
  writeFileSync(file+'.tmp',JSON.stringify(feed(view)),{mode:0o600});
  renameSync(file+'.tmp',file);
}
export function delivery(){
  try{
    const {at,state,count,last,daily,digest}=JSON.parse(readFileSync('/edge/notifications.json','utf8'));
    if(['ready','failed','waiting','off'].includes(state)&&Number.isFinite(at)&&Number.isSafeInteger(count))
      return {at,state,count,daily:typeof daily==="boolean"?daily:undefined,digest:Number.isFinite(digest)?digest:null,last:Number.isFinite(last)?last:null};
  }catch{}
}
