// V15 · Memória local dos incidentes e relatórios guardados. O Shield só mantém os últimos 20 encerrados.
const DAY=86400,KEEP=90*DAY;
export function openDiary(db){
  db.exec(`CREATE TABLE IF NOT EXISTS iq_episode(uid TEXT PRIMARY KEY, rule TEXT NOT NULL, title TEXT NOT NULL, action TEXT NOT NULL, level TEXT NOT NULL,
      first INTEGER NOT NULL, resolved INTEGER) STRICT;
    CREATE TABLE IF NOT EXISTS iq_change(at INTEGER NOT NULL, name TEXT NOT NULL, PRIMARY KEY(at,name)) STRICT;
    CREATE TABLE IF NOT EXISTS iq_report(kind TEXT NOT NULL, day TEXT NOT NULL, at INTEGER NOT NULL, body TEXT NOT NULL, PRIMARY KEY(kind,day)) STRICT;`);
  const put=db.prepare(`INSERT INTO iq_episode VALUES (?,?,?,?,?,?,?) ON CONFLICT(uid) DO UPDATE SET resolved=excluded.resolved,title=excluded.title,action=excluded.action,level=excluded.level`);
  const change=db.prepare('INSERT OR IGNORE INTO iq_change VALUES (?,?)');
  const known=new Map();
  let lastChange=0,pruned=0;
  return {
    record(rows,changes,now){
      const fresh=rows.filter(r=>r.uid&&known.get(r.uid)!==r.state+r.title);
      const events=(changes??[]).filter(c=>c.at>lastChange);
      if(!fresh.length&&!events.length&&now-pruned<DAY)return;
      db.exec('BEGIN IMMEDIATE');
      try{
        for(const r of fresh)put.run(r.uid,r.id,r.title,r.action,r.level,Math.floor(r.first),r.state==='resolved'?Math.floor(r.resolved??now):null);
        for(const c of events)change.run(Math.floor(c.at),c.name);
        db.prepare('DELETE FROM iq_episode WHERE first<?').run(Math.floor(now-KEEP));
        db.prepare('DELETE FROM iq_change WHERE at<?').run(Math.floor(now-8*DAY));
        db.exec('COMMIT');
      }catch(error){db.exec('ROLLBACK');throw error;}
      pruned=now;
      lastChange=Math.max(lastChange,...events.map(c=>c.at));
      known.clear();
      for(const r of rows)known.set(r.uid,r.state+r.title);
    },
    episodes:()=>db.prepare('SELECT uid,rule,title,action,level,first,resolved FROM iq_episode ORDER BY first').all()
      .map(e=>({...e,id:e.rule,state:e.resolved===null?'active':'resolved'})),
    changes:()=>db.prepare('SELECT at,name FROM iq_change ORDER BY at').all(),
    // Um relatório por dia e por semana. O texto fica no servidor e nunca é reescrito.
    missing(kind,day){return !db.prepare('SELECT 1 FROM iq_report WHERE kind=? AND day=?').get(kind,day);},
    save(kind,day,at,body){
      db.prepare('INSERT OR IGNORE INTO iq_report VALUES (?,?,?,?)').run(kind,day,Math.floor(at),body);
      db.prepare('DELETE FROM iq_report WHERE at<?').run(Math.floor(at-KEEP));
    },
    // Desde quando há registo: antes disso, a ausência de incidentes não quer dizer nada.
    since(){
      const first=[];
      for(const sql of ['SELECT min(day) AS t FROM shield_days','SELECT min(first) AS t FROM iq_episode'])try{first.push(db.prepare(sql).get().t);}catch{}
      const known=first.filter(Number.isFinite);
      return known.length?Math.min(...known):null;
    },
    reports:()=>db.prepare('SELECT kind,day,at FROM iq_report ORDER BY at DESC, kind').all(),
    report:(kind,day)=>db.prepare('SELECT body FROM iq_report WHERE kind=? AND day=?').get(kind,day)?.body??null,
  };
}
