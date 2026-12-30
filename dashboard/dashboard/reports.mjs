import {patterns,ruleName} from './diagnose.mjs';
import {reportText} from './insights.mjs';
import {availability,compare} from './periods.mjs';
const DAY=86400,ZONE='Europe/Lisbon';
export const localDay=t=>new Date(t*1000).toLocaleDateString('sv-SE',{timeZone:ZONE});
const hour=t=>Number(new Date(t*1000).toLocaleTimeString('en-GB',{timeZone:ZONE,hour:'2-digit'}).slice(0,2));
const count=rows=>{
  const out=new Map();
  for(const r of rows){const k=ruleName(r.id);out.set(k,(out.get(k)??0)+1);}
  return [...out].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]));
};

export function weeklyText(episodes,now,{hours=[],since=null}={}){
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
    '','## Servidor, 7 dias',...periodLines(compare(hours,now,7)),'','## Disponibilidade vista pelo Shield',...serviceLines(availability(episodes,now-7*DAY,now,since)),
    '','Acontecer junto não prova que um causou o outro.',''].join('\n');
}

const n1=v=>v===null||v===undefined?'—':v.toLocaleString('pt-PT',{maximumFractionDigits:1});
const percent=v=>(100*v).toLocaleString('pt-PT',{maximumFractionDigits:2})+' %';
function periodLines(c){
  if(c.trust==='insuficiente')return ['- Dados insuficientes: '+c.hours+' horas medidas em '+c.days*24+'.'];
  return [...c.metrics.map(m=>`- ${m.name}: ${n1(m.now)} ${m.unit}${m.change===null?', sem período anterior completo':', '+(m.change>=0?'+':'')+n1(m.change)+' do que no período anterior'}`),
    ...(c.trust==='parcial'?['- Atenção: só '+c.hours+' de '+c.days*24+' horas medidas.']:[])];
}
const serviceLines=list=>list.length?list.map(s=>`- ${s.name}: ${percent(s.share)}${s.times?', '+s.times+(s.times===1?' interrupção':' interrupções')+', '+s.minutes+' min':''}`):['- Menos de um dia de registo.'];
// Do dia 1 ao dia 1, com os meses de Lisboa.
export function monthBounds(now){
  const [y,m]=localDay(now).split('-').map(Number),at=(yy,mm)=>{
    const noon=Date.UTC(yy,mm-1,1,12)/1000,shift=hour(noon)-12;
    return noon-12*3600-shift*3600;
  };
  return {from:m===1?at(y-1,12):at(y,m-1),to:at(y,m),name:new Date(Date.UTC(m===1?y-1:y,m===1?11:m-2,15)).toLocaleDateString('pt-PT',{month:'long',year:'numeric',timeZone:'UTC'})};
}
export function monthlyText({episodes,hours,since},now){
  const {from,to,name}=monthBounds(now),size=Math.round((to-from)/DAY),inside=episodes.filter(e=>e.first>=from&&e.first<to);
  const known=since&&since>from?'Só há registo desde '+localDay(since).split('-').reverse().join('/')+'.':null;
  return ['# Relatório mensal AEGIS · '+name,'',...(known?[known,'']:[]),
    '## Servidor',...periodLines(compare(hours,to,size)),'',
    '## Disponibilidade vista pelo Shield',...serviceLines(availability(episodes,from,to,since)),'',
    '## Incidentes',`- Total: ${inside.length}`,`- Urgentes: ${inside.filter(e=>e.level==='urgent').length}`,...count(inside).slice(0,10).map(([k,n])=>`- ${k}: ${n}`),'',
    'A disponibilidade conta o tempo sem incidente aberto. Não mede a experiência de cada visitante.',''].join('\n');
}

// Às 7h ou na primeira oportunidade depois disso. Se o servidor esteve parado, faz só o de hoje.
export function due(diary,now){
  if(hour(now)<7)return [];
  const day=localDay(now),monday=new Date(day+'T12:00:00Z').getUTCDay()===1;
  // Se o servidor esteve parado no dia 1, o relatório do mês sai no primeiro dia em que houver recolha.
  const month=day.slice(0,8)+'01';
  return [...(diary.missing('diario',day)?['diario']:[]),...(monday&&diary.missing('semanal',day)?['semanal']:[]),...(diary.missing('mensal',month)?['mensal']:[])].map(kind=>({kind,day:kind==='mensal'?month:day}));
}
export function writeReports(diary,analysis,now,extra={}){
  const more={hours:extra.hours??[],since:diary.since?.()??null};
  // Antes de haver um mês de registo, um relatório mensal só teria lacunas.
  const done=due(diary,now).filter(d=>d.kind!=='mensal'||more.since!==null&&more.since<monthBounds(now).to-DAY);
  for(const {kind,day} of done){
    diary.save(kind,day,now,kind==='diario'?reportText(analysis):kind==='semanal'?weeklyText(diary.episodes(),now,more):monthlyText({episodes:diary.episodes(),...more},now));
  }
  return done;
}
