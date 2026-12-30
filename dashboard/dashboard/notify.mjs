import {writeFileSync,renameSync,readFileSync} from 'node:fs';
import {filterFeed} from './settings.mjs';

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
// O que a Autonomy propõe e o que falhou depois de aprovado. São pedidos de ajuda: levam só a regra e o nome do container.
export function asks({plans=[],recoveries=null}={},now){
  const name=t=>/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,159}$/.test(t)?t:null;
  return [...plans.filter(p=>p.verdict==='faria').map(p=>({key:p.uid+':'+p.rule,kind:p.rule,name:/^(site|tunnel)$/.test(p.rule)?name((p.action??'').split(' ').at(-1)):null})),
    ...(recoveries??[]).filter(r=>r.result==='falhou'&&now-r.at<3600).map(r=>({key:'falhou:'+r.at,kind:'falhou',name:name(r.target)}))].slice(0,20);
}
export function publish(view,settings=null,maintenance=null,help={}){
  if(process.env.AEGIS_PORT!=='8110'||!view)return;
  const file='/history/notify.json';
  writeFileSync(file+'.tmp',JSON.stringify({...filterFeed(feed(view),settings,maintenance,view.at),asks:maintenance?[]:asks(help,view.at)}),{mode:0o600});
  renameSync(file+'.tmp',file);
}
export function delivery(){
  try{
    const {at,state,count,last,daily,digest}=JSON.parse(readFileSync((process.env.AEGIS_EDGE_DIR??'/edge')+'/notifications.json','utf8'));
    if(['ready','failed','waiting','off'].includes(state)&&Number.isFinite(at)&&Number.isSafeInteger(count))
      return {at,state,count,daily:typeof daily==="boolean"?daily:undefined,digest:Number.isFinite(digest)?digest:null,last:Number.isFinite(last)?last:null};
  }catch{}
}
