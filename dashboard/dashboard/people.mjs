// V16 · Contas geridas no dashboard. A mesma tabela do contas.py: o que se cria num sítio vê-se no outro.
// Uma conta só com «aplicações» entra, vê as que lhe deste e mais nada. Só a conta principal chega aqui, e confirma-se outra vez.
import {AREAS,readAccounts} from './accounts.mjs';
import {passwordHash,validPassword} from './password.mjs';
import {APPS} from './site.mjs';
export const PROFILES={convidado:['atmosphere'],familiar:['atmosphere','apps'],tecnico:['core','atmosphere','intel','autonomy','ensaios']};
const NAME=/^[a-z][a-z0-9_-]{1,23}$/,ids=new Set(APPS.map(a=>a.id)),LIMIT=10;
const pick=(v,known)=>Array.isArray(v)&&v.length<=known.size&&new Set(v).size===v.length&&v.every(x=>known.has(x));
const areas=new Set(Object.keys(AREAS));

export function openPeople(db,now=()=>Math.floor(Date.now()/1000)){
  db.exec(`CREATE TABLE IF NOT EXISTS ac_user(name TEXT PRIMARY KEY, password TEXT NOT NULL, secret TEXT, areas TEXT NOT NULL, created INTEGER NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS ac_app(name TEXT PRIMARY KEY, apps TEXT NOT NULL) STRICT;`);
  const get=db.prepare('SELECT name,created FROM ac_user WHERE name=?');
  // null: todas as aplicações. Uma lista guardada estragada não abre nenhuma.
  const appsOf=name=>{
    const row=db.prepare('SELECT apps FROM ac_app WHERE name=?').get(name);
    if(!row)return null;
    try{const v=JSON.parse(row.apps);return pick(v,ids)?v:[];}catch{return [];}
  };
  const saveApps=(name,apps)=>apps===null?db.prepare('DELETE FROM ac_app WHERE name=?').run(name):db.prepare('INSERT OR REPLACE INTO ac_app VALUES (?,?)').run(name,JSON.stringify(apps));
  return {
    appsOf,
    list:()=>readAccounts(db).map(a=>({name:a.name,areas:a.areas,apps:appsOf(a.name),mfa:a.secret!==null,created:get.get(a.name)?.created??null})).sort((a,b)=>a.name.localeCompare(b.name)),
    async change(body){
      const {action,name,password,areas:chosen,apps=null}=body??{};
      if(typeof name!=='string'||!NAME.test(name))return [400,'O nome tem 2 a 24 letras minúsculas, números, - ou _, e começa por letra.'];
      const exists=Boolean(get.get(name));
      if(action==='criar'?exists:!exists)return exists?[409,'Essa conta já existe.']:[404,'Essa conta não existe.'];
      if(action==='criar'||action==='permissoes'){
        if(!pick(chosen,areas)||!chosen.length)return [400,'Escolhe pelo menos uma área.'];
        if(apps!==null&&!pick(apps,ids))return [400,'Aplicações inválidas.'];
      }
      if((action==='criar'||action==='palavra-passe')&&!validPassword(password))return [400,'A palavra-passe precisa de pelo menos 16 caracteres.'];
      if(action==='criar'){
        if(db.prepare('SELECT count(*) AS n FROM ac_user').get().n>=LIMIT)return [409,'O limite são '+LIMIT+' contas.'];
        const hash=await passwordHash(password);
        // A ordem é a mesma do contas.py, para as duas ferramentas escreverem igual.
        db.prepare('INSERT INTO ac_user VALUES (?,?,NULL,?,?)').run(name,hash,[...areas].filter(a=>chosen.includes(a)).join(','),now());saveApps(name,apps);
      }else if(action==='permissoes'){db.prepare('UPDATE ac_user SET areas=? WHERE name=?').run([...areas].filter(a=>chosen.includes(a)).join(','),name);saveApps(name,apps);}
      else if(action==='palavra-passe')db.prepare('UPDATE ac_user SET password=? WHERE name=?').run(await passwordHash(password),name);
      else if(action==='remover'){db.prepare('DELETE FROM ac_user WHERE name=?').run(name);saveApps(name,null);}
      else return [400,'Ação desconhecida.'];
      return [200,null];
    },
  };
}
