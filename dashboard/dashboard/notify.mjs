import {writeFileSync,renameSync,readFileSync} from 'node:fs';

export function feed(view){
  return {at:view.at,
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
    const {at,state,count,last}=JSON.parse(readFileSync('/edge/notifications.json','utf8'));
    if(['ready','failed','waiting','off'].includes(state)&&Number.isFinite(at)&&Number.isSafeInteger(count))
      return {at,state,count,last:Number.isFinite(last)?last:null};
  }catch{}
}
