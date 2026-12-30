import {migrate} from './migrations.mjs';
const types=new Set(['login','failed','limited','logout','expired','replaced','restart']);
export function audit(db){
  migrate(db,'access',[
    'CREATE TABLE IF NOT EXISTS access_v1(seq INTEGER PRIMARY KEY, at INTEGER NOT NULL, kind TEXT NOT NULL)',
    'ALTER TABLE access_v1 ADD COLUMN who TEXT',
  ]);
  const put=db.prepare('INSERT INTO access_v1(at,kind,who) VALUES (?,?,?)');
  const prune=db.prepare('DELETE FROM access_v1 WHERE at<? OR seq<=(SELECT max(seq)-2048 FROM access_v1)');
  const read=db.prepare('SELECT at,kind,who FROM access_v1 WHERE at>? AND at<=? ORDER BY seq DESC');
  let lastLimit=0,broken=false;
  return {
    // who é o nome de uma conta que existe. O que foi escrito numa entrada falhada nunca fica: pode ser uma palavra-passe no campo errado.
    add(kind,at,who=null){
      if(!types.has(kind)||!Number.isFinite(at))return;
      if(kind==='limited'&&at-lastLimit<60)return;
      try{
        put.run(Math.floor(at),kind,typeof who==='string'&&who.length<=24?who:null);
        prune.run(Math.floor(at-7*86400));
        if(kind==='limited')lastLimit=at;
      }catch{broken=true;}
    },
    snapshot(now,active){
      if(broken)return null;
      const events=read.all(now-86400,now).filter(e=>types.has(e.kind));
      return {events:events.slice(0,100),active,partial:events.length>=2048,
        logins:events.filter(e=>e.kind==='login').length,
        failed:events.filter(e=>e.kind==='failed').length,
        recent:events.filter(e=>e.kind==='failed'&&e.at>now-600).length};
    }
  };
}
const nat=n=>Number.isSafeInteger(n)&&n>=0;
const ref=s=>typeof s==='string'&&/^[a-f0-9]{12}$/.test(s);
function journal(j,at){
  if(!j||typeof j.partial!=='boolean'||!nat(j.recent)||!Array.isArray(j.events)||j.events.length>100)return;
  const totals={};
  for(const k of ['sshOK','sshFail','sudoOpen','sudoFail']){
    if(!nat(j.totals?.[k]))return;
    totals[k]=j.totals[k];
  }
  if(j.events.some(e=>!Array.isArray(e)||!nat(e[0])||e[0]>at||!['sshOK','sshFail','sshEnd','sudoOpen','sudoEnd','sudoFail'].includes(e[1])))return;
  return {totals,unverified:nat(j.unverified)?j.unverified:null,partial:j.partial,recent:j.recent,events:j.events.map(([t,k])=>[t,k])};
}
function tail(t,at){
  if(!Array.isArray(t?.peers)||!Array.isArray(t.changes)||t.peers.length>512||t.changes.length>100)return;
  if(t.peers.some(p=>!ref(p?.ref)||typeof p.online!=='boolean'||!nat(p.first)||p.first>at)||
    t.changes.some(c=>!ref(c?.ref)||!nat(c.at)||c.at>at))return;
  return {peers:t.peers.map(({ref,online,first,host})=>({ref,online,first,
    host:typeof host==='string'&&/^[A-Za-z0-9_][A-Za-z0-9_-]{0,62}$/.test(host)?host:null})),changes:t.changes.map(({ref,at})=>({ref,at}))};
}
export function evaluateAccess(raw,web,now,previous=0){
  const at=nat(raw?.at)&&raw.at>=previous&&raw.at<=now+5&&now-raw.at<=180?raw.at:0;
  const j=at?journal(raw.journal,at):null,t=at?tail(raw.tail,at):null;
  const findings=[],uncertain=[];
  const repeated=(id,name)=>findings.push({id:'access.'+id,title:name+' · Falhas repetidas',level:'review',
    action:'Pelo menos 5 falhas em 10 minutos. Verifica o histórico de acessos.'});
  if(!web)uncertain.push('access.web');
  else if(web.recent>=5)repeated('web','Dashboard');
  if(j?.recent>=5)repeated('ssh','SSH');
  else if(!j||j.partial)uncertain.push('access.ssh');
  if(!t||t.changes.length===100)uncertain.push('access.peer.');
  for(const c of t?.changes??[])if(at-c.at<3600)findings.push({id:'access.peer.'+c.ref,level:'review',
    title:'Tailscale · Novo dispositivo '+c.ref,action:'Confirma a referência em Access. O aviso encerra após uma hora de observação.'});
  return {report:{at,web,journal:j,tail:t},stamp:now,findings,uncertain};
}
