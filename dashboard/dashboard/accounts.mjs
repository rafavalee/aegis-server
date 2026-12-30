// V16 · Contas só de leitura, criadas no terminal do servidor. A conta principal fica fora desta tabela.
export const AREAS={
  core:['servidor'],atmosphere:['atmosphere','room-device'],link:['nexus','link','portal'],pihole:['pihole','shield'],
  apps:['portal'],
  intel:['intelligence'],autonomy:['autonomy'],ensaios:['ensaios'],
};
const nameOf=path=>/^\/api\/([a-z-]+)(?:\/|$)/.exec(path.toLowerCase())?.[1];
// O Vault usa a credencial Nextcloud do dono: nunca é atribuível.
export const areaOf=path=>{
  const name=nameOf(path);
  return Object.keys(AREAS).find(area=>AREAS[area].includes(name))??null;
};
// Que página depende de uma rota. O Vault não é atribuível, mas também se pode desligar.
export const moduleOf=path=>/^\/api\/vault(?:\/|$)/i.test(path)?'vault':areaOf(path);
// Recusa por omissão: uma rota nova só abre a estas contas depois de entrar na lista.
export function allows(account,method,path){
  if(!account)return true;
  if(!['GET','HEAD'].includes(method))return false;
  if(path==='/api/eu'||path==='/api/modulos')return true;
  if(/^\/(?:assets\/[\w.-]+|[\w.-]*)$/.test(path)&&!/^\/api/i.test(path))return true;
  // As aplicações abrem-se com a área da rede ou só com a delas.
  const name=nameOf(path);
  return name!==undefined&&account.areas.some(a=>AREAS[a]?.includes(name));
}
export function readAccounts(db){
  let rows;
  try{rows=db.prepare('SELECT name,password,secret,areas FROM ac_user').all();}
  catch(error){if(/no such table/.test(error.message))return [];throw error;}
  return rows.flatMap(r=>{
    const areas=String(r.areas).split(',').filter(a=>Object.hasOwn(AREAS,a));
    const ok=/^[a-z][a-z0-9_-]{1,23}$/.test(r.name)&&/^[0-9a-f]{32}:[0-9a-f]{64}$/.test(r.password)&&(r.secret===null||/^[A-Z2-7]{32}$/.test(r.secret));
    return ok&&areas.length?[{name:r.name,password:r.password,secret:r.secret,areas}]:[];
  });
}
