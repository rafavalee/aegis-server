// V18 · Configuração num só ficheiro: preferências, regras e aplicações. Sem palavras-passe, contas nem nomes de equipamentos.
export function exportConfig(shield,now=Date.now()){
  const {revision,...settings}=shield.settings().read(),{revision:_,...portal}=shield.portal().read();
  const rules=Object.fromEntries(shield.autonomy().view(now/1000).rules.map(r=>[r.id,{enabled:r.enabled,minutes:r.minutes,hours:r.hours}]));
  return {schema:1,app:'aegis',date:new Date(now).toISOString().slice(0,10),settings,portal,rules};
}
// Cada parte passa pela mesma validação do formulário. Se uma falhar, nenhuma muda.
export function importConfig(shield,value,db){
  if(value?.schema!==1||value.app!=='aegis'||typeof value.settings!=='object'||typeof value.portal!=='object'||typeof value.rules!=='object'||!value.settings||!value.portal||!value.rules)return 400;
  const s=shield.settings(),p=shield.portal(),a=shield.autonomy(),now=a.view(Date.now()/1000).rules;
  db.exec('SAVEPOINT config');
  try{
    const results=[s.change({...value.settings,revision:s.read().revision}),p.change({...value.portal,revision:p.read().revision}),
      ...Object.entries(value.rules).map(([id,r])=>a.change(id,{...r,revision:now.find(x=>x.id===id)?.revision??0}))];
    if(results.some(r=>r!==200)){db.exec('ROLLBACK TO config; RELEASE config');return 400;}
    db.exec('RELEASE config');
    return 200;
  }catch{db.exec('ROLLBACK TO config; RELEASE config');return 400;}
}
