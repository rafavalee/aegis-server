export type Level = 'urgent' | 'review' | 'unknown';
export type Finding = {id:string; level:Level; title:string; action:string};
export type Backup = {
  measured:number; published:number; verified:boolean; timer:boolean;
  result:string; history:{full:boolean}[];
};

// Only aggregate status fields enter the rule engine.
export function assess(blocking:string|undefined, measuredAt:string|undefined,
                       backup:Backup|null, now:number):Finding[] {
  const findings:Finding[]=[];
  function add(id:string,level:Level,title:string,action:string){
    findings.push({id,level,title,action});
  }
  const fresh=(t:number,limit:number)=>Number.isFinite(t) && t<=now+60 && now-t<=limit;
  if (!fresh(Date.parse(measuredAt??'')/1000,90) || !['enabled','disabled'].includes(blocking??'')){
    add('dns.unknown','unknown','Estado do filtro desconhecido','Confirma a ligação ao Pi-hole e a hora da última leitura.');
  } else if (blocking==='disabled'){
    add('dns.disabled','review','Filtragem DNS desativada','Confirma se a pausa foi intencional.');
  }
  if (!backup || !fresh(backup.measured,3600) || !fresh(backup.published,Infinity) ||
      typeof backup.timer!=='boolean' || typeof backup.verified!=='boolean' ||
      !Array.isArray(backup.history)){
    add('backup.unknown','unknown','Relatório da Chérie indisponível ou desatualizado','Verifica a recolha Recovery Status.');
  } else {
    if (!backup.verified) add('backup.hash','urgent','Integridade do arquivo por confirmar','Verifica o manifesto antes de recuperar dados.');
    if (backup.result==='failed') add('backup.failed','urgent','Falhou a última cópia da Chérie','Consulta o registo do serviço de backup.');
    else if (backup.result!=='success') add('backup.result','unknown','Última execução sem confirmação','Consulta o histórico do serviço.');
    if (!backup.timer) add('backup.timer','review','Agendamento da Chérie inativo','Verifica o temporizador no servidor.');
    if (now-backup.published>30*3600) add('backup.age','review','Arquivo com mais de 30 horas','Verifica a última publicação.');
    if (backup.history[0]?.full!==true) add('backup.coverage','review','Cópia completa por confirmar','Verifica se o snapshot inclui código e configuração.');
  }
  const rank={urgent:0,review:1,unknown:2};
  return findings.sort((a,b)=>rank[a.level]-rank[b.level]);
}

// A top-ten ranking alone cannot establish that all traffic was local.
export function dnsSample(total?:number, clients?:{ip?:string;count:number}[]){
  if(total===undefined || !Number.isSafeInteger(total) || total<0) return 'unknown';
  if(total===0) return 'empty';
  if(!Array.isArray(clients) || !clients.length) return 'unknown';
  let local=0, sum=0;
  const seen=new Set<string>();
  for(const client of clients){
    const ip=client?.ip?.toLowerCase();
    if(!ip || seen.has(ip) || !Number.isSafeInteger(client.count) || client.count<=0) return 'unknown';
    seen.add(ip);
    sum+=client.count;
    if(ip==='::1' || ip==='0:0:0:0:0:0:0:1' ||
       /^(?:::ffff:)?127(?:\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/.test(ip)) local+=client.count;
  }
  if(sum>total) return 'unknown';
  return local===total?'local':sum>local?'other':'unknown';
}

export function slotUTC(seconds:number){
  const iso=new Date(seconds*1000).toISOString();
  return iso.slice(8,10)+'/'+iso.slice(5,7)+' '+iso.slice(11,16);
}
