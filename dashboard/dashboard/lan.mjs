// V14 Nexus (experimental). Dispositivos que o Pi-hole já viu. Não envia endereços MAC.
const DAY=86400;
const num=n=>Number.isSafeInteger(n)&&n>=0;
const text=(s,max)=>typeof s==='string'&&s.length>0&&s.length<=max?s:null;

// `own`: endereços do próprio servidor, que o Pi-hole também vê e não são outro dispositivo.
export function lanDevices(body,now,own=[]){
  if(!Array.isArray(body?.devices))return null;
  const out=[];
  for(const d of body.devices.slice(0,200)){
    if(!num(d?.id)||!num(d.firstSeen)||!num(d.lastQuery)||d.hwaddr==='00:00:00:00:00:00'||d.lastQuery===0)continue;
    const ips=(Array.isArray(d.ips)?d.ips:[]).filter(a=>text(a?.ip,45)&&a.ip!=='127.0.0.1'&&a.ip!=='::1');
    if(!ips.length||ips.some(a=>own.includes(a.ip)))continue;
    const main=ips.find(a=>!a.ip.includes(':'))??ips[0];
    out.push({ref:d.id,name:text(ips.find(a=>text(a.name,120))?.name,120),ip:main.ip,
      vendor:text(d.macVendor,120),first:d.firstSeen,last:d.lastQuery,
      queries:num(d.numQueries)?d.numQueries:0,
      active:d.lastQuery>0&&now-d.lastQuery<600,isNew:d.firstSeen>0&&now-d.firstSeen<DAY});
  }
  return out.sort((a,b)=>b.last-a.last);
}
