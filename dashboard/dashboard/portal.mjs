// V16 · Portal: estado das aplicações, favoritos e ordem escolhida. A ordem é igual em todos os dispositivos.
import {APPS} from './site.mjs';
import {availability} from './periods.mjs';
const DAY=86400,known=new Set(APPS.map(a=>a.id));
const list=v=>Array.isArray(v)&&v.length<=APPS.length&&new Set(v).size===v.length&&v.every(x=>known.has(x));

export function openPortal(db){
  db.exec('CREATE TABLE IF NOT EXISTS pt_value(id INTEGER PRIMARY KEY CHECK(id=1), body TEXT NOT NULL, revision INTEGER NOT NULL) STRICT');
  const read=()=>{
    const r=db.prepare('SELECT body,revision FROM pt_value WHERE id=1').get();
    try{const v=JSON.parse(r.body);return {order:list(v.order)?v.order:[],favourites:list(v.favourites)?v.favourites:[],revision:r.revision};}
    catch{return {order:[],favourites:[],revision:r?.revision??0};}
  };
  return {read,change(body){
    const old=read(),{revision,order,favourites}=body??{};
    if(!list(order)||!list(favourites)||!Number.isInteger(revision))return 400;
    if(revision!==old.revision)return 409;
    db.prepare('INSERT OR REPLACE INTO pt_value VALUES (1,?,?)').run(JSON.stringify({order,favourites}),old.revision+1);
    return 200;
  }};
}
// Um site conta pela resposta que devolveu. Uma aplicação interna, pelo container estar a correr: isso não prova que responde.
export function apps({view,choice,only=null,episodes=[],since=null,now}){
  const docker=view?.docker?.current,fresh=docker&&now-docker.at<=180,shares=new Map(availability(episodes,now-30*DAY,now,since).map(s=>[s.rule,s]));
  const place=id=>{const i=choice.order.indexOf(id);return i<0?choice.order.length+APPS.findIndex(a=>a.id===id):i;};
  // Sem inventário atual não se sabe se foi retirada: continua à vista, sem leitura.
  return APPS.filter(a=>only===null||only.includes(a.id)).filter(a=>!a.optional||docker?.items.some(c=>a.container.test(c.name))).map(({container,site,optional,...a})=>{
    let state='unknown';
    if(site!==undefined){
      const p=view?.edge?.probes?.[site];
      if(p&&view.edge.at&&now-view.edge.at<=900)state=p.code===p.expected?'up':'down';
    }else if(fresh)state=docker.items.some(c=>container.test(c.name))?'running':'down';
    return {...a,local:a.local===true,state,share:site===undefined?null:shares.get('edge.http'+site)?.share??null,favourite:choice.favourites.includes(a.id)};
  }).sort((a,b)=>Number(b.favourite)-Number(a.favourite)||place(a.id)-place(b.id));
}
