// V17 · Calendário de manutenção: o que convém fazer e quando, a partir do que foi mesmo observado. Não executa nada.
const DAY=86400;
export function agenda({posture=null,drills=null,backup=null,now}){
  const out=[],add=(id,title,last,every,how)=>out.push({id,title,last,due:last===null?null:last+every*DAY,how,
    state:last===null?'unknown':now>=last+every*DAY?'due':now>=last+(every-Math.min(14,every/3))*DAY?'soon':'ok'});
  const ago=d=>posture.at-d*DAY;
  const drill=drills?.runs?.find(r=>r?.state==='passed');
  add('drill','Ensaio de restauro',drill?.at??null,31,'Vê Core, Ensaios de restauro');
  if(backup?.at)add('copy','Cópia no PC',backup.at,7,'Liga o PC e confirma o recibo em Core, Recovery');
  if(posture){
    const old=posture.containers.filter(c=>c.days!==null).sort((a,b)=>b.days-a.days);
    for(const c of old.filter(c=>c.days>=76).slice(0,8))add('image.'+c.name,'Rever a imagem de '+c.name,ago(c.days),90,'Lê as notas da versão nova e atualiza uma aplicação de cada vez');
    if(old.length&&!old.some(c=>c.days>=76))add('image','Rever as imagens Docker',ago(old[0].days),90,'A mais antiga é a de '+old[0].name);
    for(const s of posture.secrets.filter(s=>s.days>=351).slice(0,8))add('secret.'+s.name,'Rodar a credencial: '+s.name,ago(s.days),365,'docs/CREDENTIALS.md');
    const oldest=posture.secrets.reduce((m,s)=>Math.max(m,s.days),0);
    if(posture.secrets.length&&oldest<351)add('secret','Rever as credenciais',ago(oldest),365,'docs/CREDENTIALS.md');
  }
  const rank={due:0,unknown:1,soon:2,ok:3};
  return out.sort((a,b)=>rank[a.state]-rank[b.state]||(a.due??0)-(b.due??0));
}
