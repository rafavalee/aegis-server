// V15 · Capacidade: quanto cresce cada base de dados, quando pode faltar disco e como envelhecem os discos.
const DAY=86400,KEEP=400;
const nat=n=>Number.isSafeInteger(n)&&n>=0;
export function openCapacity(db){
  db.exec(`CREATE TABLE IF NOT EXISTS cp_size(day INTEGER NOT NULL, name TEXT NOT NULL, bytes INTEGER NOT NULL, PRIMARY KEY(day,name)) STRICT;
    CREATE TABLE IF NOT EXISTS cp_disk(day INTEGER NOT NULL, name TEXT NOT NULL, hours INTEGER, wear INTEGER, bad INTEGER, temperature INTEGER, PRIMARY KEY(day,name)) STRICT;`);
  const size=db.prepare('INSERT OR REPLACE INTO cp_size VALUES (?,?,?)'),disk=db.prepare('INSERT OR REPLACE INTO cp_disk VALUES (?,?,?,?,?,?)');
  let last=0;
  return {
    // Fica a última leitura de cada dia.
    record(posture){
      if(!posture||posture.stale||posture.at<=last)return;
      const day=Math.floor(posture.at/DAY);
      db.exec('BEGIN IMMEDIATE');
      try{
        for(const s of posture.storage)size.run(day,s.name,s.bytes);
        for(const d of posture.disks)disk.run(day,d.name,d.hours,d.wear,d.bad,d.temperature);
        for(const t of ['cp_size','cp_disk'])db.prepare(`DELETE FROM ${t} WHERE day<?`).run(day-KEEP);
        db.exec('COMMIT');
      }catch(error){db.exec('ROLLBACK');throw error;}
      last=posture.at;
    },
    sizes:()=>db.prepare('SELECT day,name,bytes FROM cp_size ORDER BY name,day').all(),
    disks:()=>db.prepare('SELECT * FROM cp_disk ORDER BY name,day').all(),
  };
}
// Mediana das inclinações entre pares: um backup grande num dia não muda a tendência.
export function slope(points){
  const all=[];
  for(let i=0;i<points.length;i++)for(let j=i+1;j<points.length;j++)if(points[j].x>points[i].x)all.push((points[j].y-points[i].y)/(points[j].x-points[i].x));
  if(!all.length)return null;
  all.sort((a,b)=>a-b);
  const at=q=>all[Math.min(all.length-1,Math.floor(q*all.length))];
  return {mid:at(0.5),low:at(0.25),high:at(0.75)};
}
export function forecast(hours,now){
  const by=new Map();
  for(const r of hours)if(Number.isFinite(r.disk)&&r.hour*3600>now-91*DAY){const d=Math.floor(r.hour/24);by.set(d,[...(by.get(d)??[]),r.disk]);}
  const points=[...by].map(([x,v])=>({x,y:v.reduce((a,b)=>a+b,0)/v.length})).sort((a,b)=>a.x-b.x),span=points.length?points.at(-1).x-points[0].x:0;
  if(points.length<14)return {state:'insufficient',days:points.length};
  const s=slope(points),free=points.at(-1).y,left=rate=>rate<-0.01?Math.floor(free/-rate):null;
  // Só se fala do futuro até ao dobro do tempo observado: para lá disso é adivinhar.
  const limit=2*span,cap=n=>n===null||n>limit?null:n;
  return {state:'ready',days:points.length,free,perDay:s.mid,limit,full:cap(left(s.mid)),soonest:cap(left(s.low)),latest:cap(left(s.high))};
}
const series=(rows,key)=>{const m=new Map();for(const r of rows)m.set(r.name,[...(m.get(r.name)??[]),{x:r.day,y:r[key]}]);return m;};
export function capacity({hours,sizes,disks,posture,now}){
  return {at:now,forecast:forecast(hours,now),
    databases:[...series(sizes,'bytes')].map(([name,p])=>{
      const recent=p.filter(x=>x.x>p.at(-1).x-91),s=recent.length>=7?slope(recent):null;
      return {name,bytes:p.at(-1).y,days:recent.length,perMonth:s?Math.round(s.mid*30):null,series:recent.slice(-60).map(x=>x.y),current:p.at(-1).x>=Math.floor(now/DAY)-1};
    }).filter(d=>d.current).sort((a,b)=>b.bytes-a.bytes),
    docker:posture?.docker??[],hardware:posture?.hardware??null,
    disks:[...new Set(disks.map(d=>d.name))].map(name=>{
      const all=disks.filter(d=>d.name===name),now=all.at(-1),first=all.find(d=>d.day>now.day-91);
      return {name,hours:now.hours,wear:now.wear,bad:now.bad,temperature:now.temperature,days:now.day-first.day,badBefore:first.bad,wearBefore:first.wear,
        hottest:all.reduce((m,d)=>nat(d.temperature)&&d.temperature>(m??-1)?d.temperature:m,null)};
    })};
}
const gib=n=>(n/1024**3).toLocaleString('pt-PT',{maximumFractionDigits:1});
export function capacityAdvice(c){
  const out=[];
  for(const d of c.disks){
    if(nat(d.bad)&&nat(d.badBefore)&&d.bad>d.badBefore)out.push({level:'urgent',title:'Disco '+d.name+' com mais setores defeituosos',action:`Eram ${d.badBefore} há ${d.days} dias e são ${d.bad}. Confirma os backups e prepara a substituição.`});
    if(d.wear>=80)out.push({level:'review',title:'Disco '+d.name+' com '+d.wear+' % de desgaste',action:'Planeia a substituição e confirma que há cópias noutro disco.'});
    if(d.temperature>=60)out.push({level:'review',title:'Disco '+d.name+' a '+d.temperature+' °C',action:'Verifica a ventilação do portátil.'});
  }
  for(const b of c.databases)if(b.perMonth>=1024**3)out.push({level:'review',title:b.name+' cresce '+gib(b.perMonth)+' GiB por mês',action:'Confirma se o crescimento é esperado: registos, versões antigas ou lixo por apagar.'});
  return out;
}
