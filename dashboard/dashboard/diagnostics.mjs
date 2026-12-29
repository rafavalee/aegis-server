// V13.9 · Diagnóstico do ESP32 a partir das leituras já recolhidas.
export function diagnose(status,rows,now){
  const a=status?.latest??null;
  const list=(rows??[]).filter(r=>r.total>0&&r.minuteUTC<=now).sort((x,y)=>x.minuteUTC-y.minuteUTC);
  const total=list.reduce((s,r)=>s+r.total,0),valid=list.reduce((s,r)=>s+r.valid,0);
  // Uma leitura a cada 30 s desde o primeiro minuto observado nas últimas 24 h.
  const expected=list.length?Math.max(1,Math.round((now-list[0].minuteUTC)/30)):0;
  const gaps=[];
  const gap=(from,to)=>{if(to-from>=180)gaps.push({from,to,minutes:Math.round((to-from)/60)});};
  for(let i=1;i<list.length;i++)gap(list[i-1].minuteUTC+60,list[i].minuteUTC);
  if(list.length)gap(list.at(-1).minuteUTC+60,now);
  return {
    age:status?.ageSeconds??null,
    rssi:a?.rssi??null,
    signal:a?(a.rssi>=-60?'Bom':a.rssi>=-72?'Razoável':'Fraco'):null,
    bootedAt:a?a.ts-a.uptime:null,
    reception:expected?Math.min(100,total/expected*100):null,
    sensorErrors:total?(total-valid)/total*100:null,
    gaps:gaps.slice(-5).reverse()
  };
}
