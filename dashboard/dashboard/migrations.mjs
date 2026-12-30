// V18 · Mudanças à base de dados com número. Cada uma corre uma vez, inteira ou nada.
// Só se acrescenta: a versão anterior do dashboard tem de continuar a ler a mesma base depois de um rollback.
export function migrate(db,area,steps,now=Math.floor(Date.now()/1000)){
  db.exec('CREATE TABLE IF NOT EXISTS db_version(area TEXT PRIMARY KEY, version INTEGER NOT NULL, at INTEGER NOT NULL) STRICT');
  const from=db.prepare('SELECT version FROM db_version WHERE area=?').get(area)?.version??0;
  // Uma base mais nova do que este código é o que se encontra depois de um rollback: fica como está.
  if(from>=steps.length)return from;
  db.exec('BEGIN IMMEDIATE');
  try{
    for(const step of steps.slice(from))typeof step==='string'?db.exec(step):step(db);
    db.prepare('INSERT INTO db_version VALUES (?,?,?) ON CONFLICT(area) DO UPDATE SET version=excluded.version,at=excluded.at').run(area,steps.length,now);
    db.exec('COMMIT');
  }catch(error){db.exec('ROLLBACK');throw error;}
  return steps.length;
}
