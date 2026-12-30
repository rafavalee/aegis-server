// V18 · Coletores de terceiros. Escrevem um ficheiro JSON numa pasta do servidor e o dashboard só o lê e valida.
import {readdirSync,readFileSync,statSync} from 'node:fs';
import {join} from 'node:path';
const LEVELS=new Set(['ok','review','unknown']),nat=n=>Number.isSafeInteger(n)&&n>=0;
const text=(s,max)=>typeof s==='string'&&s.trim()&&s.length<=max&&!/[\u0000-\u001f\u007f]/.test(s)?s:null;
export function readExtension(v,now){
  if(v?.schema!==1||!text(v.name,60)||!nat(v.at)||v.at>now+60||!nat(v.every)||v.every<60||v.every>31*86400||!Array.isArray(v.items)||!v.items.length||v.items.length>50)throw Error('Relatório inválido');
  const items=v.items.map(i=>{
    if(!LEVELS.has(i?.level)||!text(i.text,200)||(i.how!==undefined&&i.how!==null&&!text(i.how,200)))throw Error('Linha inválida');
    return {level:i.level,text:i.text,how:i.how??null};
  });
  // Falhar uma recolha é tolerado. Duas seguidas, o estado deixa de ser atual.
  return {name:v.name,at:v.at,stale:now-v.at>2.5*v.every,items};
}
export function readExtensions(dir,now){
  let names;
  try{names=readdirSync(dir).filter(n=>/^[a-z][a-z0-9-]{0,39}\.json$/.test(n)).sort().slice(0,20);}catch{return [];}
  return names.map(file=>{
    const id=file.slice(0,-5);
    try{
      if(statSync(join(dir,file)).size>65536)throw Error('Ficheiro grande demais');
      return {id,error:null,...readExtension(JSON.parse(readFileSync(join(dir,file),'utf8')),now)};
    }catch(error){return {id,name:id,at:null,stale:true,items:[],error:error instanceof SyntaxError?'JSON inválido':error.code?'Sem permissão de leitura':error.message};}
  });
}
