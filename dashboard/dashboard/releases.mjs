// V17 · O que mudou no servidor depois de cada versão do dashboard. Compara, não atribui culpas.
const HOUR=3600,DAY=86400;
const mean=v=>v.length?v.reduce((a,b)=>a+b,0)/v.length:null;
export function compareReleases({changes=[],hours=[],episodes=[],windows=[],now}){
  // Cada deploy regista a saída da versão antiga e a entrada da nova: contam como um só.
  const list=changes.filter(c=>/^aegis-release-/.test(c.name)&&c.at<=now).sort((a,b)=>a.at-b.at||a.name.localeCompare(b.name)).filter((c,i,all)=>!all[i+1]||all[i+1].at-c.at>120);
  return list.map((c,i)=>{
    const from=Math.max(c.at-DAY,list[i-1]?.at??0),to=Math.min(c.at+DAY,list[i+1]?.at??now,now);
    // A hora do próprio deploy fica de fora dos dois lados.
    const part=(a,b)=>hours.filter(h=>h.hour*HOUR>=a&&(h.hour+1)*HOUR<=b),before=part(from,c.at),after=part(c.at,to);
    const enough=before.length>=3&&after.length>=3;
    const count=(a,b)=>episodes.filter(e=>e.first>=a&&e.first<b&&!windows.some(w=>w.start<=e.first&&e.first<w.finish)).length;
    return {name:c.name,at:c.at,before:before.length,after:after.length,enough,
      metrics:enough?[['cpu','CPU','%',5],['ram','Memória','GiB',0.3],['temperature','Temperatura','°C',4]].map(([id,name,unit,floor])=>{
        const pick=r=>mean(r.map(x=>x[id]).filter(Number.isFinite)),a=pick(before),b=pick(after);
        return {id,name,unit,before:a,after:b,worse:a!==null&&b!==null&&b-a>=floor};
      }):[],incidents:enough?{before:count(from,c.at)/((c.at-from)/DAY),after:count(c.at,to)/((to-c.at)/DAY)}:null};
  }).reverse().slice(0,5);
}
