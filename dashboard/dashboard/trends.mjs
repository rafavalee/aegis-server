// V15 · Sinais lentos: erros a subir, respostas mais lentas e containers que reiniciam. Só geram sugestões, nunca incidentes.
import {SITES as HOSTS} from './site.mjs';
const nat=n=>Number.isSafeInteger(n)&&n>=0;
export function webTrends(edge){
  const out=[];
  HOSTS.forEach((host,i)=>{
    const t=edge?.traffic?.[i],p=edge?.probes?.[i];
    if(nat(t?.day?.e5)&&nat(t?.previous?.e5)&&t.day.e5>=10&&t.day.e5>=3*Math.max(1,t.previous.e5))
      out.push({level:'review',title:host+' · mais erros 5xx',action:`${t.day.e5} nas últimas 24 horas, ${t.previous.e5} nas anteriores. Vê os registos da aplicação.`});
    const now=p?.stats,old=p?.previous;
    // Com menos de 200 leituras por dia, uma hora má muda o percentil.
    if(now?.n>=200&&old?.n>=200&&now.p95>=1.5*old.p95&&now.p95-old.p95>=150)
      out.push({level:'review',title:host+' · respostas mais lentas',action:`95 % das respostas chegavam em ${old.p95} ms e agora em ${now.p95} ms. Compara com a carga do servidor.`});
  });
  return out;
}
export function restarts(posture){
  return (posture?.stale===false?posture.containers:[]).filter(c=>c.restarts>=3)
    .map(c=>({level:'review',title:c.name+' · reiniciou '+c.restarts+' vezes',action:'Desde que o container foi criado. Vê os registos: sudo docker logs --tail 50 '+c.name}));
}
export function diskGrowth(g){
  return g?.state==='unusual'?[{level:'review',title:'O disco perdeu '+g.today.toFixed(1).replace('.',',')+' GiB num dia',action:'O habitual é '+g.usual.toFixed(1).replace('.',',')+' GiB. Vê backups e imagens Docker antes de apagar seja o que for.'}]:[];
}
