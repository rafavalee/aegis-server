// V18 · O AEGIS a vigiar-se: cada recolha tem um ritmo esperado. Uma que se cala é um problema, mesmo que o último valor fosse bom.
import {readdirSync,readFileSync,statSync} from 'node:fs';
import {join} from 'node:path';
const MIN=60,DAY=86400;
export const SOURCES=[
  ['shield','docker.json','Inventário Docker',5*MIN],['shield','posture.json','Estado do servidor',40*MIN],
  ['edge','access.json','SSH, sudo e tailnet',5*MIN],['edge','nexus.json','Vizinhos da rede',5*MIN],['edge','report.json','Sondas dos sites e Cloudflare',15*MIN],['edge','notifications.json','Telegram',5*MIN],
  ['perimeter','report.json','Túneis Cloudflare',15*MIN],['reports','recovery.json','Estado dos backups',40*MIN],['reports','drills.json','Ensaios de restauro',10*MIN]];
export function health(folders,now,{host=null,shield=null,databases=[]}={}){
  const rows=SOURCES.map(([folder,file,name,limit])=>{
    try{
      const path=join(folders[folder],file),v=JSON.parse(readFileSync(path,'utf8')),at=Math.floor([v.at,v.measured].find(Number.isFinite)??statSync(path).mtimeMs/1000);
      return {name,at,limit,state:at>now+60||now-at>limit?'late':'ok'};
    // Uma opção que nunca foi instalada não é uma avaria.
    }catch(error){return {name,at:null,limit,state:error.code==='ENOENT'?'absent':'broken'};}
  });
  let extensions=[];
  try{
    extensions=readdirSync(join(folders.shield,'extensoes')).filter(f=>/^[a-z0-9-]{1,40}\.json$/.test(f)).slice(0,20).map(f=>{
      try{const v=JSON.parse(readFileSync(join(folders.shield,'extensoes',f),'utf8')),limit=2*v.every+600;return {name:'Extensão: '+String(v.name).slice(0,60),at:v.at,limit,state:now-v.at>limit?'late':'ok'};}
      catch{return {name:'Extensão: '+f,at:null,limit:DAY,state:'broken'};}
    });
  }catch{}
  const own=(name,at)=>({name,at,limit:3*MIN,state:at===null?'broken':now-at>3*MIN?'late':'ok'});
  const all=[own('Telemetria do servidor',host),own('Shield, avaliação dos incidentes',shield),...rows,...extensions];
  return {at:now,late:all.filter(r=>r.state==='late'||r.state==='broken').length,sources:all,databases};
}
