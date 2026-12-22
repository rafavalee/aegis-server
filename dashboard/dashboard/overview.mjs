const DAY=86400;
export function monitors(input,issues,docker,cf,edge,access,channel){
  const now=input.now;
  const has=id=>issues.some(x=>x.id===id);
  const a=access?.report,e=edge?.report;
  const rows=[];
  function check(key,name,at,ok){
    const stamp=Number.isFinite(at)&&at>0&&at<=now+5?Math.floor(at):null;
    rows.push({key,name,at:stamp,ok:Boolean(stamp&&ok)});
  }
  check('dns','Pi-hole',Date.parse(input.measuredAt)/1000,!has('dns.unknown'));
  check('backup','Recovery',input.backup?.measured,!has('backup.unknown'));
  check('docker','Docker',docker?.stamp,!!docker?.stamp);
  check('cf','Túneis',cf?.stamp,!has('cf.unknown'));
  check('http','Sondas HTTP',e?.at,e?.probes.every(p=>Number.isSafeInteger(p.code)));
  check('traffic','Tráfego',e?.at,e?.traffic.every(m=>!m.error&&m.recent));
  check('waf','Eventos Cloudflare',e?.at,e?.waf.every(m=>!m.error));
  check('journal','SSH e sudo',a?.at,a?.journal&&!a.journal.partial);
  check('tail','Tailscale',a?.at,a?.tail);
  check('web','Acessos web',now,a?.web);
  check('relay','Telegram',channel?.at,channel?.state==='ready'&&now-channel.at<=150);
  return rows;
}

// Record transitions in the same transaction as the incident ledger. Repeated
// polls of one five-minute slot do not increase that day's coverage.
export function calendar(db){
  db.exec(`CREATE TABLE IF NOT EXISTS shield_days(
    day INTEGER PRIMARY KEY, opened INTEGER, closed INTEGER, urgent INTEGER,
    peak INTEGER, slots INTEGER, gaps INTEGER, slot INTEGER, incomplete INTEGER
  ) STRICT`);
  const query=db.prepare('SELECT day,opened,closed,urgent,peak,slots,gaps FROM shield_days WHERE day BETWEEN ? AND ? ORDER BY day');
  const prune=db.prepare('DELETE FROM shield_days WHERE day<?');
  const upsert=db.prepare(`INSERT INTO shield_days VALUES(?,?,?,?,?,1,?,?,?)
    ON CONFLICT(day) DO UPDATE SET
    opened=opened+excluded.opened, closed=closed+excluded.closed, urgent=urgent+excluded.urgent,
    peak=max(peak,excluded.peak), slots=slots+(excluded.slot>slot),
    gaps=gaps+(excluded.incomplete AND (excluded.slot>slot OR (excluded.slot=slot AND incomplete=0))),
    incomplete=CASE WHEN excluded.slot>slot THEN excluded.incomplete ELSE max(incomplete,excluded.incomplete) END,
    slot=max(slot,excluded.slot)
    WHERE excluded.slot>=slot AND (excluded.slot>slot OR excluded.opened OR excluded.closed
       OR excluded.urgent OR excluded.peak>peak OR excluded.incomplete>incomplete)`);
  return (now,before,after,checks,save)=>{
    const day=Math.floor(now/DAY)*DAY,slot=Math.floor(now/300);
    const previous=new Map(before.map(x=>[x.uid,x]));
    let opened=0,closed=0,urgent=0,active=0;
    for(const r of after){
      const old=previous.get(r.uid);
      if(!old&&r.state==='active')opened++;
      if(old&&old.state!=='resolved'&&r.state==='resolved')closed++;
      if(r.state==='active'){
        active++;
        if(r.level==='urgent'&&old?.level!=='urgent')urgent++;
      }
    }
    const gap=Number(checks.some(x=>!x.ok));
    db.exec('BEGIN IMMEDIATE');
    try{
      save();
      upsert.run(day,opened,closed,urgent,active,gap,slot,gap);
      prune.run(day-29*DAY);
      db.exec('COMMIT');
    }catch(error){db.exec('ROLLBACK');throw error;}
    return query.all(day-29*DAY,day);
  };
}
