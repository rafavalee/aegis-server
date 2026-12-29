// Análise a partir de contagens por hora. As horas seguem o fuso do browser.
export function week(counts){
  const sum=Array.from({length:7},()=>Array.from({length:24},()=>[0,0]));
  for(const c of counts){
    const t=new Date(c.hour*3600000),cell=sum[(t.getDay()+6)%7][t.getHours()];
    cell[0]+=c.total;cell[1]+=c.samples;
  }
  return sum.map(line=>line.map(([total,samples])=>samples?total/samples:null));
}
export function days(counts){
  const out=new Map();
  for(const c of counts){
    const day=new Date(c.hour*3600000).toLocaleDateString('pt-PT',{day:'2-digit',month:'2-digit'});
    const d=out.get(day)??{day,total:0,samples:0,peak:0,hours:0};
    d.total+=c.total;d.samples+=c.samples;d.peak=Math.max(d.peak,c.peak);d.hours++;
    out.set(day,d);
  }
  return [...out.values()].map(({day,total,samples,peak,hours})=>({day,mean:total/samples,peak,hours}));
}
export function vendorTotals(devices){
  const out=new Map();
  for(const d of devices){const k=d.private?'MAC privado':d.vendor??'Não identificado';out.set(k,(out.get(k)??0)+1);}
  const all=[...out].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]));
  return all.length>8?[...all.slice(0,7),['Outros',all.slice(7).reduce((n,x)=>n+x[1],0)]]:all;
}
