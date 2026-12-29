// V15 Intelligence. Estatística e regras locais, sem serviços externos nem modelos.
const median=a=>{const s=[...a].sort((x,y)=>x-y),m=s.length>>1;return s.length%2?s[m]:(s[m-1]+s[m])/2;};

// Compara a última hora com o resto do histórico (mediana e desvio absoluto mediano).
export function deviation(points,now,floor){
  const valid=points.filter(p=>Number.isFinite(p.value)&&p.time<=now);
  const recent=valid.filter(p=>p.time>now-3600),past=valid.filter(p=>p.time<=now-3600);
  if(recent.length<2||past.length<36)return {state:'insufficient',samples:past.length};
  const usual=median(past.map(p=>p.value));
  const spread=Math.max(1.4826*median(past.map(p=>Math.abs(p.value-usual))),floor);
  const value=recent.reduce((s,p)=>s+p.value,0)/recent.length;
  const score=(value-usual)/spread;
  return {state:Math.abs(score)>=3.5?'anomaly':'normal',value,usual,score,samples:past.length};
}

// Reta de mínimos quadrados sobre o espaço livre. Só estima com um dia de dados e descida real.
export function diskForecast(points){
  const v=points.filter(p=>Number.isFinite(p.value));
  if(v.length<48||v.at(-1).time-v[0].time<86400)return null;
  const mx=v.reduce((s,p)=>s+p.time,0)/v.length,my=v.reduce((s,p)=>s+p.value,0)/v.length;
  const slope=v.reduce((s,p)=>s+(p.time-mx)*(p.value-my),0)/v.reduce((s,p)=>s+(p.time-mx)**2,0);
  const perDay=slope*86400;
  if(!(perDay<-0.05))return {perDay,daysLeft:null};
  return {perDay,daysLeft:Math.floor(v.at(-1).value/-perDay)};
}

// Incidentes que começaram com menos de cinco minutos entre si. Coincidência no tempo, não causa.
export function clusters(rows,now){
  const recent=rows.filter(r=>r.first>now-7*86400).sort((a,b)=>a.first-b.first),out=[];
  for(const r of recent){
    const last=out.at(-1);
    if(last&&r.first-last.at(-1).first<=300)last.push(r);
    else out.push([r]);
  }
  return out.filter(g=>g.length>1).slice(-5).reverse()
    .map(g=>({at:g[0].first,titles:g.map(r=>r.title)}));
}

const METRICS=[['cpu','CPU do servidor','%',5],['ram','Memória usada','GiB',0.3],['temperature','Temperatura do CPU','°C',3],
  ['room','Temperatura do quarto','°C',1],['humidity','Humidade do quarto','%',4]];

export function analyse({host,room,rows,nexus,now}){
  const series={
    cpu:host?.map(p=>({time:p.time/1000,value:p.cpu})),ram:host?.map(p=>({time:p.time/1000,value:p.ram})),
    temperature:host?.map(p=>({time:p.time/1000,value:p.temperature})),
    room:room?.filter(r=>r.valid).map(r=>({time:r.minuteUTC,value:r.t})),
    humidity:room?.filter(r=>r.valid).map(r=>({time:r.minuteUTC,value:r.h})),
  };
  const metrics=METRICS.map(([id,name,unit,floor])=>({id,name,unit,...deviation(series[id]??[],now,floor)}));
  const disk=host?diskForecast(host.map(p=>({time:p.time/1000,value:p.disk}))):null;
  const open=(rows??[]).filter(r=>r.state!=='resolved');
  const suggestions=open.map(r=>({title:r.title,action:r.action,level:r.level}));
  for(const m of metrics)if(m.state==='anomaly')suggestions.push({level:'review',title:m.name+' fora do habitual',
    action:m.id==='room'||m.id==='humidity'?'Verifica ventilação, aquecimento ou a posição do sensor.':'Consulta o histórico no Core e os contentores ativos.'});
  if(disk?.daysLeft!==null&&disk?.daysLeft<30)suggestions.push({level:'urgent',title:'Disco pode encher em cerca de '+disk.daysLeft+' dias',
    action:'Revê retenções de backup e volumes Docker antes de apagar qualquer ficheiro.'});
  const day=(rows??[]).filter(r=>r.first>now-86400);
  return {at:now,metrics,disk,clusters:clusters(rows??[],now),suggestions,
    sources:{host:!!host,room:!!room,incidents:!!rows,nexus:!!nexus},
    summary:{newIncidents:day.length,open:open.length,resolved:(rows??[]).filter(r=>r.resolved>now-86400).length,
      devices:nexus?.devices.length??null,online:nexus?.devices.filter(d=>d.online).length??null}};
}

export function reportText(r){
  const date=new Date(r.at*1000).toISOString().slice(0,16).replace('T',' ');
  const n=v=>Number.isFinite(v)?v.toFixed(1):'—';
  return ['# Relatório AEGIS · '+date+' UTC','',
    '## Últimas 24 horas',
    `- Incidentes novos: ${r.sources.incidents?r.summary.newIncidents:'sem dados'}`,
    `- Incidentes abertos: ${r.sources.incidents?r.summary.open:'sem dados'}`,
    `- Incidentes resolvidos: ${r.sources.incidents?r.summary.resolved:'sem dados'}`,
    `- Dispositivos da tailnet online: ${r.summary.online??'sem dados'} de ${r.summary.devices??'—'}`,'',
    '## Métricas (última hora contra o habitual)',
    ...r.metrics.map(m=>m.state==='insufficient'?`- ${m.name}: dados insuficientes`:
      `- ${m.name}: ${n(m.value)} ${m.unit} (habitual ${n(m.usual)})${m.state==='anomaly'?' · FORA DO HABITUAL':''}`),'',
    '## Sugestões',...(r.suggestions.length?r.suggestions.map(s=>`- ${s.title}: ${s.action}`):['- Sem sugestões.']),''].join('\n');
}

// Só identificadores e números saem daqui: nomes de dispositivos e textos de incidentes ficam no servidor.
// O Atmosphere fica fora do Telegram: só seguem métricas do servidor.
const HOST=new Set(['cpu','ram','temperature']);
export function digestSummary(r,lan){
  return {at:r.at,
    newLan:Array.isArray(lan)?lan.filter(d=>d.isNew).length:null,
    checked:r.metrics.filter(m=>HOST.has(m.id)&&m.state!=='insufficient').map(m=>m.id),
    anomalies:r.metrics.filter(m=>HOST.has(m.id)&&m.state==='anomaly').map(m=>m.id),
    online:r.summary.online,devices:r.summary.devices,diskDays:r.disk?.daysLeft??null};
}
