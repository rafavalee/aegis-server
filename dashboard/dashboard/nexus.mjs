// V14 Nexus (experimental). Histórico de presença dos pares Tailscale já recolhidos pelo Access.
// Guarda só a referência opaca, o nome e o estado; nunca endereços.
const DAY=86400;
export function nexus(db){
  db.exec(`CREATE TABLE IF NOT EXISTS nexus_device(ref TEXT PRIMARY KEY, host TEXT, first INTEGER NOT NULL,
      last INTEGER NOT NULL, online INTEGER NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS nexus_change(seq INTEGER PRIMARY KEY, at INTEGER NOT NULL, ref TEXT NOT NULL,
      online INTEGER NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS nexus_hour(hour INTEGER NOT NULL, ref TEXT NOT NULL, seen INTEGER NOT NULL,
      up INTEGER NOT NULL, PRIMARY KEY(hour,ref)) STRICT;
    CREATE TABLE IF NOT EXISTS nexus_start(id INTEGER PRIMARY KEY CHECK(id=1), at INTEGER NOT NULL) STRICT;`);
  const started=db.prepare('SELECT at FROM nexus_start');
  const begin=db.prepare('INSERT OR IGNORE INTO nexus_start VALUES (1,?)');
  const latest=db.prepare('SELECT max(last) AS at, min(first) AS since FROM nexus_device');
  const get=db.prepare('SELECT online FROM nexus_device WHERE ref=?');
  const put=db.prepare(`INSERT INTO nexus_device VALUES (?,?,?,?,?)
    ON CONFLICT(ref) DO UPDATE SET host=excluded.host, last=excluded.last, online=excluded.online`);
  const change=db.prepare('INSERT INTO nexus_change(at,ref,online) VALUES (?,?,?)');
  const sample=db.prepare(`INSERT INTO nexus_hour VALUES (?,?,1,?)
    ON CONFLICT(hour,ref) DO UPDATE SET seen=seen+1, up=up+excluded.up`);
  const devices=db.prepare('SELECT ref,host,first,last,online FROM nexus_device ORDER BY online DESC, host, ref');
  const totals=db.prepare('SELECT ref, sum(seen) AS seen, sum(up) AS up FROM nexus_hour WHERE hour>? GROUP BY ref');
  const changes=db.prepare(`SELECT c.at,c.ref,c.online,d.host FROM nexus_change c JOIN nexus_device d USING(ref)
    ORDER BY c.seq DESC LIMIT 20`);
  return {
    // Cada recolha conta uma vez, mesmo que o Shield a leia várias vezes.
    observe(peers,at){
      if(!Array.isArray(peers)||!at||at<=(latest.get().at??0))return false;
      db.exec('BEGIN IMMEDIATE');
      try{
        begin.run(at);
        for(const p of peers){
          const online=p.online?1:0,before=get.get(p.ref);
          if(before&&before.online!==online)change.run(at,p.ref,online);
          put.run(p.ref,p.host??null,p.first,at,online);
          sample.run(Math.floor(at/3600),p.ref,online);
        }
        db.prepare('DELETE FROM nexus_device WHERE last<?').run(at-30*DAY);
        db.prepare('DELETE FROM nexus_hour WHERE hour<?').run(Math.floor((at-7*DAY)/3600));
        db.prepare('DELETE FROM nexus_change WHERE at<? OR seq<=(SELECT max(seq)-2000 FROM nexus_change)').run(at-30*DAY);
        db.exec('COMMIT');
      }catch(error){db.exec('ROLLBACK');throw error;}
      return true;
    },
    snapshot(now){
      const {at,since}=latest.get();
      if(!at)return null;
      const day=new Map(totals.all(Math.floor(now/3600)-24).map(r=>[r.ref,r]));
      const fresh=now-at<=180;
      return {at,since:started.get()?.at??at,fresh,
        devices:devices.all().map(d=>{
          const t=day.get(d.ref),visible=d.last===at;
          return {ref:d.ref,host:d.host,first:d.first,last:d.last,visible,
            online:fresh&&visible?d.online===1:null,
            isNew:d.first>since&&now-d.first<DAY,
            samples:t?.seen??0,availability:t?t.up/t.seen:null};
        }),
        changes:changes.all().map(c=>({...c,online:c.online===1}))};
    }
  };
}
