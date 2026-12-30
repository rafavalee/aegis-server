// V17 · Motor de regras em simulação. Decide e regista o que faria. Este ficheiro não tem forma de executar nada.
import {readFileSync} from 'node:fs';
import {diagnose,groups} from './diagnose.mjs';
import {isQuiet} from './settings.mjs';
import {SITE_CONTAINERS} from './site.mjs';
const MINUTE=60,DAY=86400,KEEP=90*DAY;
// Bases de dados e o próprio túnel de acesso ficam sempre de fora.
const PROTECTED=/(^|-)(db|database|mariadb|mysql|postgres|redis)(-|$)|^aegis-(release|preview)-/;

export const RULES=[
  {id:'site',name:'Reiniciar um site que deixou de responder',minutes:10,limit:2,match:/^edge\.http[0-2]$/,
    target:r=>SITE_CONTAINERS[Number(r.id.at(-1))],command:t=>'sudo docker restart '+t,shared:['server','tunnel','path']},
  {id:'tunnel',name:'Reiniciar o conector do túnel Cloudflare',minutes:10,limit:2,match:/^cf\.tunnel\./,
    target:()=>/(^|-)(tunnel|cloudflared)(-|$)/,command:t=>'sudo docker restart '+t,shared:['server']},
  {id:'dns',name:'Voltar a ligar a filtragem do Pi-hole',minutes:60,limit:2,match:/^dns\.disabled$/,
    target:()=>/^pihole(-|$)/,command:t=>'sudo docker exec '+t+' pihole enable',shared:['server']},
  {id:'collector',name:'Reiniciar a recolha da rede',minutes:15,limit:2,match:/^access\.collector$/,
    command:()=>'sudo systemctl restart aegis-nexus.timer',shared:['server']},
  {id:'backup',name:'Repetir um backup da Chérie que falhou',minutes:15,limit:1,match:/^backup\.failed$/,
    command:()=>'sudo systemctl start cherie-backup.service',shared:['server']},
];

export function plan({rows,containers,at,changes=[],boot=null,stops=[],settings={},log=[],now,suspended=false,maintenance=null}){
  // A suspensão geral vale mais do que qualquer regra: nem sequer avalia.
  if(suspended)return [];
  const out=[],open=rows.filter(r=>r.state!=='resolved');
  const causes=new Map();
  for(const g of groups(rows,now)){
    const d=diagnose(g,{changes,boot,stops});
    for(const r of g)causes.set(r.uid,d.hypotheses.filter(h=>h.strength!=='fraca'));
  }
  const lastChange=Math.max(0,...changes.filter(c=>c.at<=now).map(c=>c.at));
  for(const r of open){
    const rule=RULES.find(x=>x.match.test(r.id)),set=settings[rule?.id]??{};
    if(!rule||set.enabled===false)continue;
    const minutes=set.minutes??rule.minutes,age=now-r.first;
    const say=(verdict,reason,action=null)=>out.push({rule:rule.id,uid:r.uid,title:r.title,verdict,reason,action});
    if(maintenance){say('espera','Há uma manutenção em curso.');continue;}
    if(set.hours&&!isQuiet(set.hours,now)){say('espera',`Esta regra só atua das ${set.hours.from} h às ${set.hours.to} h.`);continue;}
    if(r.state!=='active'){say('recusa','A leitura atual não confirma o problema.');continue;}
    if(age<minutes*MINUTE){say('espera',`Dá ${minutes} min para recuperar sozinho. Passaram ${Math.floor(age/60)}.`);continue;}
    if(boot!==null&&now-boot<10*MINUTE){say('espera','O servidor arrancou há menos de 10 min.');continue;}
    if(now-lastChange<10*MINUTE){say('espera','Houve uma alteração em containers há menos de 10 min.');continue;}
    const shared=(causes.get(r.uid)??[]).find(h=>rule.shared.includes(h.key));
    if(shared){say('recusa',`A causa provável é outra: ${shared.cause.toLowerCase()}.`);continue;}
    let target='',stopped=false;
    if(rule.target){
      if(!containers||now-at>180){say('recusa','O inventário Docker não está atual.');continue;}
      const fits=c=>rule.target(r).test(c)&&!PROTECTED.test(c);
      let found=containers.filter(fits);
      // O inventário só traz containers a correr. Um que parou só aparece nas alterações do último dia.
      if(!found.length){found=[...new Set(changes.filter(c=>c.at<=now&&c.at>now-DAY).map(c=>c.name).filter(fits))];stopped=found.length===1;}
      if(found.length!==1){say('recusa',found.length?'Há mais do que um container possível.':'Não encontrei o container certo.');continue;}
      target=found[0];
    }
    const action=rule.command(target);
    if(log.filter(l=>l.verdict==='faria'&&l.action===action&&l.uid!==r.uid&&l.at>now-DAY).length>=rule.limit){
      say('recusa','Já o teria feito o máximo de vezes nas últimas 24 h. Precisa de ti.');continue;}
    say('faria',`Aberto há ${Math.floor(age/60)} min, sem outra causa provável.${stopped?' O container está parado.':''}`,action);
  }
  return out;
}

export function openAutonomy(db){
  db.exec(`CREATE TABLE IF NOT EXISTS au_rule(id TEXT PRIMARY KEY, enabled INTEGER NOT NULL, minutes INTEGER NOT NULL, revision INTEGER NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS au_log(id INTEGER PRIMARY KEY, at INTEGER NOT NULL, rule TEXT NOT NULL, uid TEXT NOT NULL, title TEXT NOT NULL,
      verdict TEXT NOT NULL, reason TEXT NOT NULL, action TEXT, ended INTEGER) STRICT;
    CREATE INDEX IF NOT EXISTS au_incident ON au_log(uid,rule,id);
    CREATE TABLE IF NOT EXISTS au_hours(id TEXT PRIMARY KEY, start INTEGER NOT NULL, finish INTEGER NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS au_seen(id INTEGER PRIMARY KEY CHECK(id=1), at INTEGER NOT NULL) STRICT;`);
  const last=db.prepare('SELECT verdict FROM au_log WHERE rule=? AND uid=? ORDER BY id DESC LIMIT 1');
  const put=db.prepare('INSERT INTO au_log(at,rule,uid,title,verdict,reason,action) VALUES (?,?,?,?,?,?,?)');
  const end=db.prepare('UPDATE au_log SET ended=? WHERE uid=? AND ended IS NULL');
  const settings=()=>{
    const hours=new Map(db.prepare('SELECT * FROM au_hours').all().map(h=>[h.id,{from:h.start,to:h.finish}]));
    return Object.fromEntries(db.prepare('SELECT * FROM au_rule').all().map(r=>[r.id,{enabled:r.enabled===1,minutes:r.minutes,revision:r.revision,hours:hours.get(r.id)??null}]));
  };
  const log=()=>db.prepare('SELECT * FROM au_log ORDER BY id DESC LIMIT 200').all();
  let current=[],at=null,suspended=false,maintenance=null;
  return {
    run(input){
      current=plan({...input,settings:settings(),log:log()});
      at=input.now;suspended=input.suspended===true;maintenance=input.maintenance??null;
      for(const d of current)if(d.verdict!=='espera'&&last.get(d.rule,d.uid)?.verdict!==d.verdict)
        put.run(Math.floor(at),d.rule,d.uid,d.title,d.verdict,d.reason,d.action);
      for(const r of input.rows)if(r.state==='resolved')end.run(Math.floor(r.resolved??at),r.uid);
      db.prepare('DELETE FROM au_log WHERE at<?').run(Math.floor(at-KEEP));
      return current;
    },
    change(id,body){
      const rule=RULES.find(r=>r.id===id),old=settings()[id];
      if(!rule)return 404;
      const {enabled,minutes,revision,hours=old?.hours??null}=body??{},ok=n=>Number.isInteger(n)&&n>=0&&n<=23;
      if(typeof enabled!=='boolean'||!Number.isInteger(minutes)||minutes<5||minutes>240)return 400;
      if(hours!==null&&!(ok(hours?.from)&&ok(hours?.to)&&hours.from!==hours.to))return 400;
      if((old?.revision??0)!==revision)return 409;
      db.prepare('INSERT OR REPLACE INTO au_rule VALUES (?,?,?,?)').run(id,enabled?1:0,minutes,revision+1);
      if(hours)db.prepare('INSERT OR REPLACE INTO au_hours VALUES (?,?,?)').run(id,hours.from,hours.to);
      else db.prepare('DELETE FROM au_hours WHERE id=?').run(id);
      return 200;
    },
    // Um incidente que terminou por causa de uma recuperação aprovada não se resolveu sozinho.
    view(now,recoveries=null){
      const set=settings(),entries=log(),would=entries.filter(e=>e.verdict==='faria');
      const helped=e=>(recoveries??[]).some(r=>r.result==='recuperado'&&r.at>=e.at-60&&(e.ended===null||r.at<=e.ended+60)&&(e.action??'').split(' ').includes(r.target));
      const alone=would.filter(e=>e.ended!==null&&!helped(e)).map(e=>e.ended-e.at).sort((a,b)=>a-b);
      return {recoveries,at,stale:at===null||now-at>180,suspended,maintenance,current,log:entries.slice(0,50),
        rules:RULES.map(r=>({id:r.id,name:r.name,limit:r.limit,enabled:set[r.id]?.enabled??true,minutes:set[r.id]?.minutes??r.minutes,revision:set[r.id]?.revision??0,hours:set[r.id]?.hours??null})),
        stats:{would:would.length,helped:would.filter(helped).length,alone:alone.length,median:alone.length?alone[alone.length>>1]:null,refused:entries.filter(e=>e.verdict==='recusa').length}};
    },
    log,
    seen:()=>db.prepare('SELECT at FROM au_seen').get()?.at??0,
    see(value,now){
      if(!Number.isSafeInteger(value)||value<0||value>now+5)return false;
      db.prepare('INSERT INTO au_seen VALUES (1,?) ON CONFLICT(id) DO UPDATE SET at=max(at,excluded.at)').run(value);
      return true;
    },
  };
}

// Central de avisos: um só sítio para o que mudou. Não envia nada.
export function notices({episodes=[],log=[],inventory=null,reports=[],recoveries=null,now}){
  const since=now-7*DAY,out=[];
  const add=(at,view,text,level='info')=>{if(at>since&&at<=now+5)out.push({at,view,text,level});};
  for(const e of episodes){
    add(e.first,'pihole',e.title,e.level==='urgent'?'urgente':'aviso');
    if(e.resolved!==null&&e.resolved!==undefined)add(e.resolved,'pihole','Encerrado · '+e.title);
  }
  for(const l of log)add(l.at,'autonomy',(l.verdict==='faria'?'Simulação: faria · ':'Simulação: não atuava · ')+l.title);
  for(const r of recoveries??[])add(r.at,'autonomy',r.result==='recuperado'?'Recuperado com a tua aprovação · '+r.target:'A recuperação falhou, precisa de ti · '+r.target,r.result==='recuperado'?'info':'urgente');
  const names=new Map((inventory?.devices??[]).flatMap(d=>[d,...(d.also??[])]).map(d=>[d.id,d.name??d.vendor??'Equipamento']));
  for(const e of inventory?.events??[])if(e.kind==='novo')add(e.at,'link','Novo na rede · '+(names.get(e.device)??'Equipamento'));
  for(const r of reports)add(r.at,'intel',r.kind==='diario'?'Relatório diário pronto':r.kind==='semanal'?'Relatório semanal pronto':'Relatório mensal pronto');
  return out.sort((a,b)=>b.at-a.at).slice(0,100);
}

// O executor corre fora daqui, no terminal, e deixa um resumo. null quer dizer que nunca foi usado.
export function readRecoveries(path){
  let v;
  try{v=JSON.parse(readFileSync(path,'utf8'));}catch{return null;}
  const nat=n=>Number.isSafeInteger(n)&&n>=0,text=s=>typeof s==='string'&&s.length>0&&s.length<=200&&!/[\u0000-\u001f\u007f]/.test(s);
  if(v?.schema!==1||!Array.isArray(v.items))return null;
  return v.items.filter(i=>nat(i?.at)&&text(i.target)&&text(i.incident)&&['recuperado','falhou','incompleto'].includes(i.result)&&(i.seconds===null||nat(i.seconds)))
    .slice(-50).reverse().map(({at,target,incident,result,seconds})=>({at,target,incident,result,seconds}));
}
