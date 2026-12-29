import {patterns,ruleName} from './diagnose.mjs';
import {reportText} from './insights.mjs';
const DAY=86400,ZONE='Europe/Lisbon';
export const localDay=t=>new Date(t*1000).toLocaleDateString('sv-SE',{timeZone:ZONE});
const hour=t=>Number(new Date(t*1000).toLocaleTimeString('en-GB',{timeZone:ZONE,hour:'2-digit'}).slice(0,2));
const count=rows=>{
  const out=new Map();
  for(const r of rows){const k=ruleName(r.id);out.set(k,(out.get(k)??0)+1);}
  return [...out].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]));
};

export function weeklyText(episodes,now){
  const week=episodes.filter(e=>e.first>now-7*DAY),before=episodes.filter(e=>e.first<=now-7*DAY&&e.first>now-14*DAY);
  const complete=episodes.length>0&&episodes[0].first<=now-14*DAY;
  const lengths=week.filter(e=>e.resolved!==null).map(e=>e.resolved-e.first).sort((a,b)=>a-b);
  const minutes=lengths.length?Math.round(lengths[lengths.length>>1]/60):null;
  const learned=patterns(episodes);
  return ['# Relatório semanal AEGIS · '+localDay(now),'',
    `- Incidentes: ${week.length} (${complete?before.length+' na semana anterior':'sem semana anterior completa para comparar'})`,
    `- Ainda abertos: ${week.filter(e=>e.resolved===null).length}`,
    `- Duração mediana dos encerrados: ${minutes===null?'sem dados':minutes+' min'}`,'',
    '## Mais frequentes',...(week.length?count(week).slice(0,8).map(([k,n])=>`- ${k}: ${n}`):['- Sem incidentes.']),'',
    '## Costumam acontecer juntos',...(learned.length?learned.map(p=>`- ${ruleName(p.a)} e depois ${ruleName(p.b)}: ${p.hits} de ${p.total} vezes`):['- Ainda sem repetições suficientes.']),
    '','Acontecer junto não prova que um causou o outro.',''].join('\n');
}

// Às 7h ou na primeira oportunidade depois disso. Se o servidor esteve parado, faz só o de hoje.
export function due(diary,now){
  if(hour(now)<7)return [];
  const day=localDay(now),monday=new Date(day+'T12:00:00Z').getUTCDay()===1;
  return [...(diary.missing('diario',day)?['diario']:[]),...(monday&&diary.missing('semanal',day)?['semanal']:[])].map(kind=>({kind,day}));
}
export function writeReports(diary,analysis,now){
  const done=due(diary,now);
  for(const {kind,day} of done)diary.save(kind,day,now,kind==='diario'?reportText(analysis):weeklyText(diary.episodes(),now));
  return done;
}
