// V17 · Manutenção planeada, avisos por área e horas de silêncio. Os avisos urgentes passam sempre.
import {localHour} from './devices.mjs';
const DAY=86400;
export const AREAS={dns:'Pi-hole',backup:'Backups',docker:'Docker',cf:'Túneis',edge:'Sites',access:'Acessos e rede'};
const hourOk=n=>Number.isInteger(n)&&n>=0&&n<=23;
// Só estas páginas se podem desligar. Shield, Core e Link sustentam as outras.
export const MODULES={vault:'Vault',atmosphere:'Atmosphere',intel:'Intelligence',autonomy:'Autonomy',ensaios:'Ensaios'};
const defaults={muted:[],quiet:null,suspended:false,off:[],services:[],always:[]};
const service=s=>typeof s==='string'&&/^(site:[0-9]|container:[a-zA-Z0-9][a-zA-Z0-9_.-]{0,159})$/.test(s);
// Que serviço está por trás de um incidente. O resto continua a depender da área.
export const serviceOf=id=>{const web=/^edge\.(?:http|errors|peak)(\d)$/.exec(id),box=/^docker\.[a-z]+\.(.+)$/.exec(id);return web?'site:'+web[1]:box?'container:'+box[1]:null;};
const subset=(v,all)=>Array.isArray(v)&&new Set(v).size===v.length&&v.every(a=>typeof a==='string'&&Object.hasOwn(all,a));

export function openSettings(db){
  db.exec(`CREATE TABLE IF NOT EXISTS st_value(id INTEGER PRIMARY KEY CHECK(id=1), body TEXT NOT NULL, revision INTEGER NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS st_window(id INTEGER PRIMARY KEY, start INTEGER NOT NULL, finish INTEGER NOT NULL, note TEXT NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS st_delivery(at INTEGER PRIMARY KEY, total INTEGER NOT NULL) STRICT;`);
  const read=()=>{
    const r=db.prepare('SELECT body,revision FROM st_value WHERE id=1').get();
    try{return {...defaults,...JSON.parse(r.body),revision:r.revision};}catch{return {...defaults,revision:0};}
  };
  const windows=()=>db.prepare('SELECT id,start,finish,note FROM st_window ORDER BY start DESC LIMIT 100').all();
  const current=now=>db.prepare('SELECT id,start,finish,note FROM st_window WHERE start<=? AND finish>? ORDER BY finish DESC LIMIT 1').get(Math.floor(now),Math.floor(now))??null;
  return {
    read,windows,current,
    change(body){
      const old=read(),{revision,muted,quiet,suspended,off=old.off,services=old.services,always=old.always}=body??{};
      if(revision!==old.revision)return Number.isInteger(revision)?409:400;
      if(!subset(muted,AREAS)||!subset(always,AREAS)||!subset(off,MODULES)||typeof suspended!=='boolean')return 400;
      if(!Array.isArray(services)||services.length>100||new Set(services).size!==services.length||!services.every(service))return 400;
      if(quiet!==null&&!(hourOk(quiet?.from)&&hourOk(quiet?.to)&&quiet.from!==quiet.to))return 400;
      db.prepare('INSERT OR REPLACE INTO st_value VALUES (1,?,?)').run(JSON.stringify({muted,quiet:quiet&&{from:quiet.from,to:quiet.to},suspended,off,services,always:always.filter(a=>!muted.includes(a))}),old.revision+1);
      return 200;
    },
    // Começa agora, fica marcada ou acaba já. Uma manutenção esquecida acaba sozinha.
    maintain(body,now){
      now=Math.floor(now);
      const open=current(now);
      if(body?.stop===true){if(!open)return 409;db.prepare('UPDATE st_window SET finish=? WHERE id=?').run(Math.max(now,open.start+1),open.id);return 200;}
      if(body?.cancel!==undefined)return Number.isInteger(body.cancel)&&db.prepare('DELETE FROM st_window WHERE id=? AND start>?').run(body.cancel,now).changes?200:409;
      const {minutes,note,start=now}=body??{};
      if(!Number.isSafeInteger(start)||start<now-60||start>now+90*DAY)return 400;
      if(!Number.isInteger(minutes)||minutes<10||minutes>480||typeof note!=='string'||note.length>100||/[\u0000-\u001f\u007f]/u.test(note))return 400;
      const finish=start+minutes*60;
      if(db.prepare('SELECT 1 FROM st_window WHERE start<? AND finish>?').get(finish,Math.max(start,now)))return 409;
      db.prepare('INSERT INTO st_window(start,finish,note) VALUES (?,?,?)').run(start,finish,note.trim());
      db.prepare('DELETE FROM st_window WHERE finish<?').run(now-400*DAY);
      return 200;
    },
    // O emissor só publica o total e a hora da última. Cada mudança fica aqui como uma entrega.
    delivered(channel){
      if(!Number.isSafeInteger(channel?.last)||!Number.isSafeInteger(channel?.count))return;
      if(db.prepare('INSERT OR IGNORE INTO st_delivery VALUES (?,?)').run(channel.last,channel.count).changes)
        db.prepare('DELETE FROM st_delivery WHERE at<?').run(channel.last-90*DAY);
    },
    deliveries:()=>db.prepare('SELECT at,total FROM st_delivery ORDER BY at DESC LIMIT 30').all(),
  };
}
export function isQuiet(quiet,now){
  if(!quiet)return false;
  const h=localHour(now/3600).hour;
  return quiet.from<quiet.to?h>=quiet.from&&h<quiet.to:h>=quiet.from||h<quiet.to;
}
const area=id=>id.split('.')[0];
// O que segue para o Telegram. O que fica retido volta a ser avaliado: se ainda estiver ativo depois, é enviado nessa altura.
export function filterFeed(feed,settings,maintenance,now){
  if(!settings)return feed;
  const hold=Boolean(maintenance)||isQuiet(settings.quiet,now);
  // Uma área com prioridade passa as horas de silêncio. A manutenção continua a reter, porque aí a falha é esperada.
  const passes=r=>!maintenance&&settings.always?.includes(area(r.id))&&!settings.services?.includes(serviceOf(r.id));
  return {...feed,
    rows:feed.rows.filter(r=>r.level==='urgent'||passes(r)||!hold&&(r.state==='resolved'||!settings.muted.includes(area(r.id))&&!settings.services?.includes(serviceOf(r.id)))),
    changes:settings.muted.includes('docker')||hold&&(maintenance||!settings.always?.includes('docker'))?[]:feed.changes};
}
export const during=(windows,t)=>windows.find(w=>w.start<=t&&t<w.finish)??null;
