// V14.1 Nexus: inventário único da rede. Junta provas de várias fontes sem alterar decisões manuais.
// Uma entrada antiga na cache ARP identifica um equipamento, mas não prova que está ligado.
import {confidence,duplicates,guessType,routine,TYPES} from './devices.mjs';
const MINUTE=60,DAY=86400;
// No primeiro dia o Nexus está a aprender a casa: nada conta como novo.
const LEARN=DAY,KEEP=30*DAY,KEEP_PRESENCE=7*DAY,KEEP_COUNT=35*DAY,LOST=3600;
const TRUST=['unknown','known','trusted','guest'];
const FRESH=180,CONFIRM=5*MINUTE,QUERY=10*MINUTE,ESTIMATE=30*MINUTE;
const nat=n=>Number.isSafeInteger(n)&&n>=0;
const text=(s,max)=>typeof s==='string'&&s.length>0&&s.length<=max?s:null;
const isRef=s=>typeof s==='string'&&/^[a-f0-9]{12}$/.test(s);
const isIp=s=>typeof s==='string'&&/^[0-9a-f.:]{2,45}$/.test(s);
const base=d=>({ref:d.ref,end:/^[0-9a-f]{2}$/.test(d.end)?d.end:null,private:d.private===true,vendor:text(d.vendor,60)});

export function readNeighbors(v,now){
  if(!nat(v?.at)||v.at>now+5||!Array.isArray(v.devices)||v.devices.length>256)return null;
  const devices=v.devices.filter(d=>isRef(d?.ref)).map(d=>({...base(d),ips:(Array.isArray(d.ips)?d.ips:[]).filter(isIp).slice(0,8),
    confirmed:nat(d.confirmed)?v.at-d.confirmed:null,seen:nat(d.seen)?v.at-d.seen:null,
    name:text(d.name,60),self:d.self===true,gateway:d.gateway===true,scan:Array.isArray(d.how)&&d.how.includes('scan')}));
  return {at:v.at,scan:nat(v.scan)?v.scan:null,devices};
}
export function readRouter(v,now){
  if(!nat(v?.at)||v.at>now+5||!Array.isArray(v.devices)||!v.devices.length||v.devices.length>128)return null;
  return {at:v.at,devices:v.devices.filter(d=>isRef(d?.ref)).map(d=>({...base(d),ip:isIp(d.ip)?d.ip:null,name:text(d.name,60),link:text(d.link,30)}))};
}

export function openInventory(db){
  db.exec(`CREATE TABLE IF NOT EXISTS nx_device(id INTEGER PRIMARY KEY, kind TEXT NOT NULL, first INTEGER NOT NULL,
      seen INTEGER, confirm_until INTEGER NOT NULL DEFAULT 0, estimate_until INTEGER NOT NULL DEFAULT 0,
      offline INTEGER NOT NULL DEFAULT 0) STRICT;
    CREATE TABLE IF NOT EXISTS nx_identity(source TEXT NOT NULL, ref TEXT NOT NULL, device INTEGER NOT NULL, label TEXT,
      vendor TEXT, tail TEXT, private INTEGER NOT NULL DEFAULT 0, link TEXT, role TEXT, last INTEGER NOT NULL,
      PRIMARY KEY(source,ref)) STRICT;
    CREATE TABLE IF NOT EXISTS nx_address(device INTEGER NOT NULL, ip TEXT NOT NULL, first INTEGER NOT NULL,
      last INTEGER NOT NULL, PRIMARY KEY(device,ip)) STRICT;
    CREATE TABLE IF NOT EXISTS nx_hour(hour INTEGER NOT NULL, device INTEGER NOT NULL, samples INTEGER NOT NULL,
      confirmed INTEGER NOT NULL, estimated INTEGER NOT NULL, PRIMARY KEY(hour,device)) STRICT;
    CREATE TABLE IF NOT EXISTS nx_source(source TEXT PRIMARY KEY, ok INTEGER, failed INTEGER) STRICT;
    CREATE TABLE IF NOT EXISTS nx_class(device INTEGER PRIMARY KEY, name TEXT, trust TEXT NOT NULL, track INTEGER NOT NULL,
      revision INTEGER NOT NULL, at INTEGER NOT NULL, same INTEGER, alert INTEGER NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS nx_count(hour INTEGER PRIMARY KEY, samples INTEGER NOT NULL, total INTEGER NOT NULL, peak INTEGER NOT NULL,
      router INTEGER NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS nx_presence(device INTEGER PRIMARY KEY, present INTEGER NOT NULL, absent INTEGER) STRICT;
    CREATE TABLE IF NOT EXISTS nx_event(id INTEGER PRIMARY KEY, at INTEGER NOT NULL, device INTEGER NOT NULL, kind TEXT NOT NULL, detail TEXT) STRICT;
    CREATE TABLE IF NOT EXISTS nx_type(device INTEGER PRIMARY KEY, type TEXT NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS nx_start(id INTEGER PRIMARY KEY CHECK(id=1), at INTEGER NOT NULL) STRICT;`);
  const q=Object.fromEntries(Object.entries({
    find:'SELECT device FROM nx_identity WHERE source=? AND ref=?',
    create:'INSERT INTO nx_device(kind,first) VALUES (?,?)',
    link:`INSERT INTO nx_identity VALUES (@source,@ref,@device,@label,@vendor,@tail,@private,@link,@role,@last)
      ON CONFLICT(source,ref) DO UPDATE SET label=coalesce(excluded.label,label), vendor=coalesce(excluded.vendor,vendor),
      tail=coalesce(excluded.tail,tail), link=coalesce(excluded.link,link), role=excluded.role, last=max(last,excluded.last)`,
    address:`INSERT INTO nx_address VALUES (?,?,?,?) ON CONFLICT(device,ip) DO UPDATE SET last=max(last,excluded.last)`,
    proof:`UPDATE nx_device SET seen=max(coalesce(seen,0),@seen), confirm_until=max(confirm_until,@confirm),
      estimate_until=max(estimate_until,@estimate), offline=0 WHERE id=@id`,
    off:'UPDATE nx_device SET offline=1, confirm_until=0, estimate_until=0 WHERE id=?',
    ok:'INSERT INTO nx_source VALUES (?,?,NULL) ON CONFLICT(source) DO UPDATE SET ok=max(coalesce(ok,0),excluded.ok)',
    failed:'INSERT INTO nx_source VALUES (?,NULL,?) ON CONFLICT(source) DO UPDATE SET failed=excluded.failed',
    sources:'SELECT source,ok,failed FROM nx_source',
    start:'INSERT OR IGNORE INTO nx_start VALUES (1,?)',started:'SELECT at FROM nx_start',
    // Conta a presença de todos os equipamentos já conhecidos, só quando houve recolha.
    hour:`INSERT INTO nx_hour SELECT @hour,id,1,confirm_until>=@now,confirm_until<@now AND estimate_until>=@now FROM nx_device WHERE seen IS NOT NULL
      ON CONFLICT(hour,device) DO UPDATE SET samples=samples+1, confirmed=confirmed+excluded.confirmed, estimated=estimated+excluded.estimated`,
    // Quantos equipamentos, sem dizer quais.
    count:`INSERT INTO nx_count SELECT @hour,1,n,n,r FROM (SELECT coalesce(sum(NOT fixed),0) AS n,coalesce(max(router),0) AS r FROM
      (SELECT EXISTS(SELECT 1 FROM nx_identity i WHERE i.device=d.id AND i.role IS NOT NULL) AS fixed,
        EXISTS(SELECT 1 FROM nx_identity i WHERE i.device=d.id AND i.role='router') AS router
        FROM nx_device d WHERE kind='fisico' AND max(confirm_until,estimate_until)>=@now))
      WHERE true ON CONFLICT(hour) DO UPDATE SET samples=samples+1,total=total+excluded.total,peak=max(peak,excluded.peak),router=router+excluded.router`,
    counts:'SELECT hour,samples,total,peak,router FROM nx_count WHERE hour>? ORDER BY hour',
    forget:"DELETE FROM nx_source WHERE source IN ('vizinhos','descoberta')",
    devices:'SELECT * FROM nx_device ORDER BY id',identities:'SELECT * FROM nx_identity ORDER BY source',
    addresses:'SELECT device,ip,last FROM nx_address ORDER BY last DESC, ip',types:'SELECT device,type FROM nx_type',
    setType:'INSERT OR REPLACE INTO nx_type VALUES (?,?)',dropType:'DELETE FROM nx_type WHERE device=?',
    joinedTo:'SELECT count(*) AS n FROM nx_class WHERE same=?',
    listed:"SELECT i.ref,i.device,d.seen FROM nx_identity i JOIN nx_device d ON d.id=i.device WHERE i.source='mac'",
    classes:'SELECT * FROM nx_class',device:'SELECT * FROM nx_device WHERE id=?',class:'SELECT * FROM nx_class WHERE device=?',
    classify:'INSERT OR REPLACE INTO nx_class VALUES (?,?,?,?,?,?,?,?)',
    known4:"SELECT count(*) AS n,coalesce(sum(ip=?),0) AS same FROM nx_address WHERE device=? AND ip NOT LIKE '%:%'",
    event:'INSERT INTO nx_event(at,device,kind,detail) VALUES (?,?,?,?)',
    events:'SELECT id,at,device,kind,detail FROM nx_event ORDER BY id DESC LIMIT 500',
    presence:'SELECT * FROM nx_presence WHERE device=?',present:'INSERT OR REPLACE INTO nx_presence VALUES (?,?,?)',
    hours:'SELECT hour,samples,confirmed,estimated FROM nx_hour WHERE device=? AND hour>? ORDER BY hour',
    totals:'SELECT device,sum(samples) AS samples,sum(confirmed) AS confirmed,sum(estimated) AS estimated FROM nx_hour WHERE hour>? GROUP BY device',
  }).map(([k,sql])=>[k,db.prepare(sql)]));
  let last=0,refs=new Set(),routerAt=null;
  const settle={};
  const tracked=(d,c)=>c?c.track===1:d.kind==='sensor';

  function device(source,item,kind,at,extra={}){
    let id=q.find.get(source,item.ref)?.device;
    if(!id){
      id=Number(q.create.run(kind,at).lastInsertRowid);
      if(kind==='fisico'&&at>q.started.get().at+10*MINUTE)q.event.run(at,id,'novo',null);
    }
    q.link.run({source,ref:item.ref,device:id,label:extra.label??null,vendor:item.vendor??null,tail:item.end??null,
      private:item.private?1:0,link:extra.link??null,role:extra.role??null,last:at});
    return id;
  }
  const prove=(id,seen,confirm,estimate)=>q.proof.run({id,seen,confirm,estimate});

  function apply({neighbors,router,tail,lan,room,removed},now){
    if(removed)q.forget.run();
    const byIp=new Map();
    const mark=(name,ok)=>ok?q.ok.run(name,ok):q.failed.run(name,now);
    const fresh=neighbors&&now-neighbors.at<=FRESH;
    if(!removed)mark('vizinhos',fresh?neighbors.at:0);
    if(fresh){
      if(neighbors.scan)q.ok.run('descoberta',neighbors.scan);
      for(const d of neighbors.devices){
        const id=device('mac',d,'fisico',neighbors.at,{label:d.name,role:d.self?'servidor':d.gateway?'router':null});
        for(const ip of d.ips){
          if(!ip.includes(':')){const a=q.known4.get(ip,id);if(a.n&&!a.same)q.event.run(neighbors.at,id,'endereco',ip);}
          q.address.run(id,ip,neighbors.at,neighbors.at);byIp.set(ip,id);}
        const seen=Math.max(d.confirmed??0,d.seen??0);
        if(seen)prove(id,seen,d.confirmed===null?0:d.confirmed+CONFIRM,seen+ESTIMATE);
      }
    }
    if(!router)refs=new Set();
    if(router){
      q.ok.run('router',router.at);
      refs=new Set(router.devices.map(d=>d.ref));routerAt=router.at;
      // A lista do router dá nomes e cobertura. Não prova presença: é uma fotografia antiga.
      for(const d of router.devices)device('mac',d,'fisico',router.at,{label:d.name,link:d.link});
    }
    // O Pi-hole vê os clientes pelo IP. Só conta se o servidor souber de quem é esse IP agora.
    mark('pi-hole',lan?now:0);
    for(const d of lan??[]){
      const id=byIp.get(d.ip);
      if(!id||!d.last||now-d.last>ESTIMATE)continue;
      prove(id,d.last,d.last+QUERY,d.last+ESTIMATE);
      if(d.name)db.prepare("UPDATE nx_identity SET label=coalesce(label,?) WHERE source='mac' AND device=?").run(d.name.slice(0,60),id);
    }
    const tailFresh=tail&&now-tail.at<=FRESH;
    mark('tailscale',tailFresh?tail.at:0);
    if(tailFresh)for(const p of tail.peers){
      const id=device('tailscale',{ref:p.ref},'tailnet',tail.at,{label:(p.host||'Dispositivo')+' · '+p.ref.slice(-4).toUpperCase()});
      if(p.online)prove(id,tail.at,tail.at+CONFIRM,tail.at+ESTIMATE);else q.off.run(id);
    }
    mark('mqtt',room?now:0);
    if(room){
      const id=device('mqtt',{ref:'quarto'},'sensor',now,{label:'ESP32 · quarto'});
      if(['online','sensor_error'].includes(room))prove(id,now,now+CONFIRM,now+ESTIMATE);
      else if(room==='offline')q.off.run(id);
    }
    transitions({fisico:fresh,tailnet:tailFresh,sensor:Boolean(room)},now);
    if(fresh){q.hour.run({hour:Math.floor(now/3600),now});q.count.run({hour:Math.floor(now/3600),now});}
    db.prepare('DELETE FROM nx_count WHERE hour<?').run(Math.floor((now-KEEP_COUNT)/3600));
    db.prepare('DELETE FROM nx_address WHERE last<?').run(now-30*DAY);
    // Horários revelam hábitos de quem vive em casa: só fica o necessário para a percentagem de 24 horas.
    // Onde o registo está ligado, cinco semanas permitem ver a rotina.
    const kept=[...new Map(q.classes.all().map(c=>[c.device,c]))].filter(([,c])=>c.track===1).map(([id])=>id);
    db.prepare('DELETE FROM nx_hour WHERE hour<? AND (hour<? OR device NOT IN (SELECT value FROM json_each(?)))').run(Math.floor((now-2*DAY)/3600),Math.floor((now-KEEP_COUNT)/3600),JSON.stringify(kept));
    db.prepare('DELETE FROM nx_identity WHERE last<? AND device NOT IN (SELECT device FROM nx_class)').run(now-90*DAY);
    db.prepare("DELETE FROM nx_event WHERE at<? OR (at<? AND kind IN ('presente','ausente'))").run(now-KEEP,now-KEEP_PRESENCE);
    db.exec(`DELETE FROM nx_device WHERE id NOT IN (SELECT device FROM nx_identity);
      DELETE FROM nx_type WHERE device NOT IN (SELECT id FROM nx_device);
      DELETE FROM nx_address WHERE device NOT IN (SELECT id FROM nx_device);
      DELETE FROM nx_hour WHERE device NOT IN (SELECT id FROM nx_device);
      DELETE FROM nx_presence WHERE device NOT IN (SELECT id FROM nx_device);
      DELETE FROM nx_event WHERE device NOT IN (SELECT id FROM nx_device);`);
  }

  // Horários só ficam guardados nos equipamentos em que isso foi ligado. Uma recolha parada nunca conta como ausência.
  function transitions(ready,now){
    const classes=new Map(q.classes.all().map(c=>[c.device,c]));
    for(const kind of Object.keys(ready))settle[kind]=ready[kind]?settle[kind]??now+ESTIMATE:null;
    for(const d of q.devices.all()){
      if(!ready[d.kind]||!tracked(d,classes.get(d.id)))continue;
      const on=!d.offline&&Math.max(d.confirm_until,d.estimate_until)>=now,p=q.presence.get(d.id);
      if(!p||on&&(!p.present||p.absent)){
        if(p&&!p.present)q.event.run(now,d.id,'presente',null);
        q.present.run(d.id,on?1:0,null);
      }else if(!on&&p.present&&now>=settle[d.kind]){
        if(!p.absent)q.present.run(d.id,1,now);
        else if(now-p.absent>=CONFIRM){q.event.run(now,d.id,'ausente',d.seen?String(d.seen):null);q.present.run(d.id,0,null);}
      }
    }
  }

  return {
    // Decisões manuais: nunca são alteradas pela descoberta automática.
    classify(id,body,now){
      now=Math.floor(now);
      const d=Number.isSafeInteger(id)?q.device.get(id):null;
      if(!d)return 404;
      const {revision,name,trust,track}=body??{},old=q.class.get(id);
      const same=body?.same===undefined?old?.same??null:body.same;
      if(!nat(revision)||typeof name!=='string'||name.length>60||/[\u0000-\u001f\u007f]/u.test(name)||
        !TRUST.includes(trust)||typeof track!=='boolean')return 400;
      const alert=body.alert===undefined?old?.alert===1:body.alert;
      if(typeof alert!=='boolean'||alert&&d.kind!=='fisico')return 400;
      const type=body.type===undefined?undefined:body.type;
      if(type!==undefined&&type!==null&&!Object.hasOwn(TYPES,type))return 400;
      // Junta-se sempre a um equipamento físico que não esteja junto a outro. Com um só nível nunca há ciclos.
      if(same!==null){
        if(!Number.isSafeInteger(same)||same===id||q.device.get(same)?.kind!=='fisico'||(q.class.get(same)?.same??null)!==null)return 400;
        const role=q.identities.all().some(i=>i.role&&i.device===id);
        if(d.kind==='fisico'&&(role||q.joinedTo.get(id).n))return 400;
      }
      if((old?.revision??0)!==revision)return 409;
      db.exec('BEGIN IMMEDIATE');
      try{
        q.classify.run(id,name.trim()||null,trust,track?1:0,revision+1,now,same,alert?1:0);
        if(type===null)q.dropType.run(id);else if(type)q.setType.run(id,type);
        if((old?.trust??'unknown')!==trust)q.event.run(now,id,'classificado',trust);
        if(!track){
          db.prepare("DELETE FROM nx_event WHERE device=? AND kind IN ('presente','ausente')").run(id);
          db.prepare('DELETE FROM nx_presence WHERE device=?').run(id);
        }
        db.exec('COMMIT');
      }catch(error){db.exec('ROLLBACK');throw error;}
      return 200;
    },
    observe(input,now){
      now=Math.floor(now);
      if(now-last<55&&now>=last)return false;
      db.exec('BEGIN IMMEDIATE');
      try{q.start.run(now);apply(input,now);db.exec('COMMIT');}
      catch(error){db.exec('ROLLBACK');throw error;}
      last=now;
      return true;
    },
    snapshot(now){
      now=Math.floor(now);
      const started=q.started.get()?.at;
      if(!started)return null;
      const group=(rows,key='device')=>Map.groupBy(rows,r=>r[key]);
      const ids=group(q.identities.all()),ips=group(q.addresses.all()),types=new Map(q.types.all().map(t=>[t.device,t.type]));
      const totals=new Map(q.totals.all(Math.floor(now/3600)-24).map(t=>[t.device,t]));
      const sources=q.sources.all().map(s=>({...s,fresh:s.source==='router'?now-(s.ok??0)<7*DAY:now-(s.ok??0)<=(s.source==='descoberta'?ESTIMATE:FRESH)}));
      const working=name=>sources.find(s=>s.source===name)?.fresh===true;
      const origin={fisico:'vizinhos',tailnet:'tailscale',sensor:'mqtt'};
      const classes=new Map(q.classes.all().map(c=>[c.device,c])),hour=Math.floor(now/3600);
      const devices=q.devices.all().map(d=>{
        const c=classes.get(d.id),role=(ids.get(d.id)??[]).find(i=>i.role)?.role??null;
        const all=ids.get(d.id)??[],pick=k=>all.find(i=>i[k])?.[k]??null,t=totals.get(d.id);
        const state=!working(origin[d.kind])?'sem_dados':d.offline?'offline':d.confirm_until>=now?'confirmada':
          d.estimate_until>=now?'estimada':d.seen?'antiga':'nunca';
        const long=c?.track===1?q.hours.all(d.id,hour-35*24).map(h=>[h.hour,(h.confirmed+h.estimated)/h.samples]):null;
        const addresses=ips.get(d.id)??[],on=['confirmada','estimada'].includes(state)?true:['antiga','offline'].includes(state)?false:null;
        const from=[...(all.some(i=>i.source==='mac'&&refs.has(i.ref))?['router']:[]),...(d.seen!==null?[origin[d.kind]]:[])];
        const device={id:d.id,kind:d.kind,name:c?.name??pick('label'),autoName:pick('label'),
          trust:c?.trust??(d.kind==='fisico'&&!role?'unknown':'trusted'),revision:c?.revision??0,same:c?.same??null,alert:c?.alert===1,also:[],track:tracked(d,c),
          hours:tracked(d,c)?q.hours.all(d.id,hour-24).map(h=>[h.hour,(h.confirmed+h.estimated)/h.samples]):null,vendor:pick('vendor'),end:pick('tail'),private:all.some(i=>i.private),
          link:pick('link'),role,ips:addresses.filter(a=>a.last>now-DAY).map(a=>a.ip),lastIp:addresses.find(a=>!a.ip.includes(':'))?.ip??null,from,type:types.get(d.id)??null,routine:routine(long,now,on),first:d.first,seen:d.seen,state,
          isNew:d.kind==='fisico'&&d.seen!==null&&d.first>started+LEARN&&now-d.first<DAY,
          samples:t?.samples??0,present:t?(t.confirmed+t.estimated)/t.samples:null};
        return {...device,guess:guessType(device)};
      });
      // Estar online na tailnet não prova que o equipamento está em casa: os estados ficam separados.
      const physical=new Map(devices.filter(d=>d.kind==='fisico').map(d=>[d.id,d]));
      const joined=devices.filter(d=>{const p=physical.get(d.same);p?.also.push(d);return !p;});
      // O mesmo equipamento com dois endereços: vale a prova mais recente dos dois.
      const rank=['confirmada','estimada','antiga','offline','nunca','sem_dados'];
      for(const d of joined)for(const a of d.also)if(a.kind==='fisico'){
        if(rank.indexOf(a.state)<rank.indexOf(d.state))d.state=a.state;
        d.seen=Math.max(d.seen??0,a.seen??0)||null;d.first=Math.min(d.first,a.first);d.isNew=false;
        d.ips=[...new Set([...d.ips,...a.ips])];
        if(a.present!==null)d.present=Math.min(1,(d.present??0)+a.present);
        d.samples=Math.max(d.samples,a.samples);
      }
      for(const d of joined)d.confidence=confidence(d);
      const listed=q.listed.all().filter(r=>refs.has(r.ref)),hidden=new Map(devices.map(d=>[d.id,d]));
      return {at:last||null,started,sources,devices:joined,duplicates:duplicates(joined),events:q.events.all(),
        settled:settle.fisico!=null&&now>=settle.fisico,counts:q.counts.all(Math.floor((now-KEEP_COUNT)/3600)),coverage:refs.size?{total:refs.size,at:routerAt,
        seen:listed.filter(r=>r.seen!==null&&now-r.seen<DAY).length,
        missing:listed.filter(r=>r.seen===null||now-r.seen>=DAY).map(r=>({id:hidden.get(r.device)?.same??r.device,name:hidden.get(r.device)?.name??hidden.get(r.device)?.vendor??'Sem nome',seen:r.seen}))}:null};
    }
  };
}

// Avisos do Nexus para o Shield. `uncertain` impede fechar um aviso quando a recolha não permite saber.
export function networkFindings(view,now){
  const findings=[],uncertain=[];
  const collector=view?.sources.find(s=>s.source==='vizinhos');
  if(collector?.ok&&now-collector.ok>900)findings.push({id:'access.collector',level:'review',title:'Rede · recolha do Nexus parada',
    action:'Sem dados há mais de 15 minutos. No servidor: aegis doctor.'});
  if(!collector)return {findings,uncertain};
  if(!collector.fresh)return {findings,uncertain:['access.devices','access.lost.',...(findings.length?[]:['access.collector'])]};
  const n=view.devices.filter(d=>d.isNew&&d.trust==='unknown').length;
  if(n)findings.push({id:'access.devices',level:'review',title:'Rede · '+(n===1?'1 equipamento novo':n+' equipamentos novos')+' por classificar',
    action:'Confirma na página Link se o reconheces. Um MAC privado que mudou também aparece como novo.'});
  // Depois de uma paragem, espera que os equipamentos tenham tempo de voltar a responder.
  if(!view.settled)uncertain.push('access.lost.');
  else for(const d of view.devices)if(d.alert&&d.seen&&now-d.seen>LOST)findings.push({id:'access.lost.'+d.id,level:'review',
    title:'Rede · '+(d.name??d.vendor??'Equipamento')+' sem responder',action:'Sem prova de presença há mais de uma hora. Confirma a alimentação e a rede.'});
  return {findings,uncertain};
}
