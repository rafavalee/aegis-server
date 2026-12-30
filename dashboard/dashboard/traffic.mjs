// V15 · Pedidos habituais de cada site, por hora do dia. O coletor só guarda um dia: aqui fica o total de cada hora fechada.
import {SITES} from './site.mjs';
import {localHour} from './devices.mjs';
const HOUR=3600,KEEP=400*24;
export function openTraffic(db){
  db.exec('CREATE TABLE IF NOT EXISTS tf_hour(hour INTEGER NOT NULL, site INTEGER NOT NULL, requests INTEGER NOT NULL, PRIMARY KEY(hour,site)) STRICT');
  const put=db.prepare('INSERT OR REPLACE INTO tf_hour VALUES (?,?,?)');
  let last=0;
  return {
    // Cada ponto conta os 15 minutos anteriores. Quatro janelas seguidas fazem uma hora, qualquer que seja o intervalo entre leituras.
    record(edge,now){
      if(!edge||!(edge.at>last)||!Array.isArray(edge.traffic))return;
      const closed=Math.floor(Math.min(now,edge.end??now)/HOUR);
      db.exec('BEGIN IMMEDIATE');
      try{
        edge.traffic.slice(0,SITES.length).forEach((t,site)=>{
          const by=new Map();
          for(const p of Array.isArray(t?.trend)?t.trend:[])if(Number.isSafeInteger(p?.at)&&Number.isSafeInteger(p?.value)&&p.value>=0){
            const hour=Math.floor((p.at-1)/HOUR);
            if(hour<closed)by.set(hour,[...(by.get(hour)??[]),p.value]);
          }
          // Com menos de meia hora de leituras, a hora fica em branco em vez de parecer calma.
          for(const [hour,v] of by)if(v.length>=2)put.run(hour,site,Math.round(4*v.reduce((a,b)=>a+b,0)/v.length));
        });
        db.prepare('DELETE FROM tf_hour WHERE hour<?').run(closed-KEEP);
        db.exec('COMMIT');
      }catch(error){db.exec('ROLLBACK');throw error;}
      last=edge.at;
    },
    rows:()=>db.prepare('SELECT hour,site,requests FROM tf_hour ORDER BY hour').all(),
  };
}
const median=v=>{const s=[...v].sort((a,b)=>a-b);return s.length?s[s.length>>1]:null;};
// O habitual a uma hora é a mediana dessa mesma hora nos outros dias, em Lisboa. Precisa de três.
export function habits(rows,now){
  const from=Math.floor(now/HOUR)-28*24;
  return SITES.map((name,site)=>{
    const own=rows.filter(r=>r.site===site&&r.hour>=from),latest=own.at(-1)??null,by=Array.from({length:24},()=>[]);
    for(const r of own)if(r!==latest)by[localHour(r.hour).hour].push(r.requests);
    const usual=by.map(v=>v.length>=3?median(v):null),at=latest&&now/HOUR-latest.hour<3?localHour(latest.hour).hour:null,normal=at===null?null:usual[at],known=usual.filter(n=>n!==null);
    // Em sites com poucos pedidos, o dobro de quase nada não quer dizer nada.
    const state=at===null?'unknown':normal===null?'learning':latest.requests>=100&&latest.requests>=3*Math.max(1,normal)?'high':normal>=100&&latest.requests*3<=normal?'low':'usual';
    return {name,hours:own.length,latest:at===null?null:{hour:at,requests:latest.requests},usual:normal,state,profile:usual,peak:known.length===24?usual.indexOf(Math.max(...known)):null};
  });
}
