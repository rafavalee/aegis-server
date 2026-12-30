// V17 · Registo de alterações: quem mudou o quê no dashboard. Guarda a ação e o alvo, nunca o conteúdo.
const KEEP=400*86400;
const KNOWN=[
  [/^\/api\/avisos\/preferencias$/,'Mudou as preferências'],[/^\/api\/avisos\/manutencao$/,'Marcou ou terminou uma manutenção'],[/^\/api\/avisos\/vistos$/,null],
  [/^\/api\/autonomy\/regras\/([a-z]{1,20})$/,'Mudou a regra'],[/^\/api\/shield\/incidents\/([0-9a-f-]{1,8})[0-9a-f-]*\/actions$/,'Anotou o incidente'],
  [/^\/api\/nexus\/dispositivos\/(\d{1,9})$/,'Classificou o equipamento'],[/^\/api\/portal$/,'Ordenou as aplicações'],[/^\/api\/room-device$/,'Mudou o ESP32'],
  [/^\/api\/vault\/ficheiro$/,'Enviou um ficheiro'],[/^\/api\/vault\/pasta$/,'Criou uma pasta'],[/^\/api\/vault\/partilhas\/(\d{1,15})$/,'Mudou o link público'],[/^\/api\/vault\/etiquetas\/(\d{1,15})$/,'Etiquetou o ficheiro'],
  [/^\/api\/sessoes\/terminar$/,'Terminou as outras sessões'],[/^\/api\/contas$/,'Mudou uma conta'],[/^\/api\/configuracao$/,'Importou a configuração'],
];
export function describe(path){
  for(const [pattern,text] of KNOWN){const m=pattern.exec(path);if(m)return text&&text+(m[1]?' '+m[1]:'');}
  return 'Alteração não catalogada';
}
export function openTrail(db){
  db.exec('CREATE TABLE IF NOT EXISTS tr_change(id INTEGER PRIMARY KEY, at INTEGER NOT NULL, who TEXT NOT NULL, what TEXT NOT NULL) STRICT');
  return {
    add(at,who,path){
      const what=describe(path);
      if(!what)return;
      db.prepare('INSERT INTO tr_change(at,who,what) VALUES (?,?,?)').run(Math.floor(at),who,what);
      db.prepare('DELETE FROM tr_change WHERE at<?').run(Math.floor(at-KEEP));
    },
    rows:()=>db.prepare('SELECT at,who,what FROM tr_change ORDER BY id DESC LIMIT 200').all(),
  };
}
// Tudo o que mudou, venha de onde vier: do dashboard, do terminal ou de uma versão nova.
export function trail({changes=[],recoveries=null,decisions=[],releases=[]}){
  return [...changes.map(c=>({...c,kind:'dashboard'})),
    ...(recoveries??[]).map(r=>({at:r.at,who:'Terminal',what:(r.result==='recuperado'?'Recuperou ':'Tentou recuperar ')+r.target,kind:'terminal'})),
    ...decisions.map(d=>({at:d.at,who:'Autonomy',what:(d.verdict==='faria'?'Propôs agir · ':'Decidiu não agir · ')+d.title,kind:'autonomy'})),
    ...releases.map(at=>({at,who:'Terminal',what:'Instalou uma versão do dashboard',kind:'terminal'}))].sort((a,b)=>b.at-a.at).slice(0,200);
}
