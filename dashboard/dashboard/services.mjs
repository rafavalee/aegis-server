// V15 · Disponibilidade por container e dependências entre serviços. Só usa o que o inventário Docker e o Shield já dizem.
import {DEPENDS} from './site.mjs';
const DAY=86400,KEEP=400;
// O dashboard muda de nome a cada versão. As previews não são um serviço.
export const label=name=>/^aegis-release-/.test(name)?'aegis-dashboard':/^aegis-(preview|ensaio)-/.test(name)?null:name;

export function openServices(db){
  db.exec('CREATE TABLE IF NOT EXISTS sv_day(day INTEGER NOT NULL, name TEXT NOT NULL, up INTEGER NOT NULL, total INTEGER NOT NULL, PRIMARY KEY(day,name)) STRICT');
  const add=db.prepare('INSERT INTO sv_day VALUES (?,?,?,1) ON CONFLICT(day,name) DO UPDATE SET up=up+excluded.up,total=total+1');
  const known=db.prepare('SELECT DISTINCT name FROM sv_day WHERE day>=? AND up>0');
  let last=0;
  return {
    // Uma leitura por inventário novo. Um serviço que deixou de aparecer conta como parado durante dois dias, e depois considera-se retirado.
    record(report){
      if(!report||!(report.at>last)||!Array.isArray(report.items))return;
      const day=Math.floor(report.at/DAY),up=new Set(report.items.map(i=>label(i.name)).filter(Boolean));
      db.exec('BEGIN IMMEDIATE');
      try{
        for(const name of new Set([...up,...known.all(day-2).map(r=>r.name)]))add.run(day,name,up.has(name)?1:0);
        db.prepare('DELETE FROM sv_day WHERE day<?').run(day-KEEP);
        db.exec('COMMIT');
      }catch(error){db.exec('ROLLBACK');throw error;}
      last=report.at;
    },
    rows:()=>db.prepare('SELECT * FROM sv_day ORDER BY name,day').all(),
  };
}
// Percentagem das leituras em que o container estava a correr. Os que existiram menos de uma hora, como as análises, ficam de fora.
export function containerShare(rows,now,days){
  const from=Math.floor(now/DAY)-days+1,by=new Map();
  for(const r of rows)if(r.day>=from){const x=by.get(r.name)??{up:0,total:0,days:0};by.set(r.name,{up:x.up+r.up,total:x.total+r.total,days:x.days+1});}
  return [...by].filter(([,x])=>x.up>=60).map(([name,x])=>({name,share:x.up/x.total,readings:x.total,days:x.days})).sort((a,b)=>a.share-b.share||a.name.localeCompare(b.name));
}
// Quem depende de quem. Se uma base falha, o que está por cima aparece como afetado e não como outra avaria.
export function dependencies({running,rows,fresh}){
  const open=new Set(rows.filter(r=>r.state==='active').map(r=>r.id)),state=new Map();
  const direct=n=>{
    if(n.rules?.some(r=>open.has(r)))return 'down';
    // Com o conector parado também falham todos os sites, e a culpa não é da Internet.
    if(n.all?.length>1&&n.all.every(r=>open.has(r))&&!(fresh&&running&&!running.some(c=>n.given.test(c))))return 'down';
    if(n.container)return !fresh||!running?'unknown':running.some(c=>n.container.test(c))?'ok':'down';
    return n.rules||n.all?'ok':'unknown';
  };
  for(const n of DEPENDS)state.set(n.id,direct(n));
  const cause=(n,seen=new Set())=>{
    for(const id of n.needs??[]){
      if(seen.has(id))continue;
      seen.add(id);
      const d=DEPENDS.find(x=>x.id===id),deeper=cause(d,seen);
      if(deeper)return deeper;
      if(state.get(id)==='down')return d;
    }
    return null;
  };
  return DEPENDS.map(n=>{
    const root=cause(n);
    return {id:n.id,name:n.name,needs:(n.needs??[]).map(id=>DEPENDS.find(x=>x.id===id).name),state:root?'affected':state.get(n.id),cause:root?.name??null,
      reaches:DEPENDS.filter(x=>x.id!==n.id&&(function up(y){return (y.needs??[]).some(id=>id===n.id||up(DEPENDS.find(z=>z.id===id)));})(x)).map(x=>x.name)};
  });
}
