import {openPeople} from './dashboard/people.mjs';
import {describe,openTrail,trail} from './dashboard/trail.mjs';
import {health} from './dashboard/health.mjs';
import {exportConfig,importConfig} from './dashboard/config.mjs';
import {sequence} from './dashboard/diagnose.mjs';
import {tags} from './dashboard/vault.mjs';
import {openSettings} from './dashboard/settings.mjs';
import {openPortal} from './dashboard/portal.mjs';
import {habits,openTraffic} from './dashboard/traffic.mjs';
import {asks} from './dashboard/notify.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {containerShare,dependencies,openServices} from './dashboard/services.mjs';
import {audit} from './dashboard/access.mjs';
import {migrate} from './dashboard/migrations.mjs';
import {notices,openAutonomy,readRecoveries} from './dashboard/autonomy.mjs';
import {compareReleases} from './dashboard/releases.mjs';
import {DEPENDS,SITES,SITE_CONTAINERS} from './dashboard/site.mjs';

const DAY=86400,T=20000*DAY;
const names=[...SITE_CONTAINERS.map(r=>r.source.slice(1).replaceAll('\\','')+'-1'),'x-tunnel-1','nextcloud-db-1','nextcloud-redis-1','nextcloud-app-1','pihole-pihole-1'];
const open=(...ids)=>ids.map(id=>({id,state:'active'}));
const states=(rows,running=names,fresh=true)=>Object.fromEntries(dependencies({running,rows,fresh}).map(n=>[n.id,n]));

test('Serviços · tempo a correr por container, sem contar previews nem análises curtas',()=>{
  const s=openServices(new DatabaseSync(':memory:'));
  const report=(i,...list)=>s.record({at:T+i*60,items:list.map(name=>({name}))});
  for(let i=1;i<=200;i++)report(i,'aegis-release-'+(i<100?'a':'b'),...(i<151?['web-1']:[]),...(i<20?['analise']:[]),'aegis-preview-x');
  report(200,'web-1');
  const list=containerShare(s.rows(),T+DAY-1,7);
  assert.deepEqual(list.map(x=>[x.name,x.share]),[['web-1',0.75],['aegis-dashboard',1]]);
  for(let d=1;d<=5;d++)s.record({at:T+d*DAY+60,items:[{name:'aegis-release-b'}]});
  assert.equal(s.rows().filter(r=>r.name==='web-1').length,3);
  assert.deepEqual(containerShare([],T,30),[]);
});
test('Dependências · a base em falha explica o que está por cima',()=>{
  const calm=states([]);
  assert.ok(Object.values(calm).every(n=>n.state==='ok'&&!n.cause));
  const db=states([],names.filter(n=>n!=='nextcloud-db-1'));
  assert.deepEqual([db.mariadb.state,db.nextcloud.state,db.nextcloud.cause,db.redis.state],['down','affected','MariaDB','ok']);
  assert.deepEqual(db.mariadb.reaches,['Nextcloud']);
});
test('Dependências · distingue um site, o túnel e a Internet',()=>{
  const one=states(open('edge.http0'));
  assert.deepEqual([one.site0.state,one.site1.state,one.tunnel.state,one.internet.state],['down','ok','ok','ok']);
  const all=SITES.map((_,i)=>'edge.http'+i),net=states(open(...all));
  assert.deepEqual([net.internet.state,net.tunnel.state,net.site2.state,net.site2.cause],['down','affected','affected','Ligação à Internet']);
  const tunnel=states(open(...all),names.filter(n=>n!=='x-tunnel-1'));
  assert.deepEqual([tunnel.internet.state,tunnel.tunnel.state,tunnel.site0.cause],['ok','down','Túnel Cloudflare']);
  assert.equal(states([],null,false).redis.state,'unknown');
  assert.ok(DEPENDS.every(n=>(n.needs??[]).every(id=>DEPENDS.some(x=>x.id===id))));
});
test('Autonomy · o resumo das recuperações é validado e chega aos avisos',()=>{
  const path=join(mkdtempSync(join(tmpdir(),'rec-')),'r.json'),good={at:T,target:'web-1',incident:'Site em baixo',result:'recuperado',seconds:22};
  assert.equal(readRecoveries(path),null);
  writeFileSync(path,JSON.stringify({schema:1,items:[good,{...good,result:'falhou',at:T+9},{...good,target:'a\nb'},{...good,result:'x'},{...good,seconds:-1}]}));
  assert.deepEqual(readRecoveries(path).map(r=>r.result),['falhou','recuperado']);
  assert.deepEqual(notices({recoveries:readRecoveries(path),now:T+10}).map(n=>[n.level,n.view]),[['urgente','autonomy'],['info','autonomy']]);
  writeFileSync(path,'{');
  assert.equal(readRecoveries(path),null);
});
test('Autonomy · uma recuperação aprovada não conta como resolvida sozinha',()=>{
  const db=new DatabaseSync(':memory:'),a=openAutonomy(db),put=db.prepare("INSERT INTO au_log(at,rule,uid,title,verdict,reason,action,ended) VALUES (?,'site',?,'Site','faria','',?,?)");
  put.run(T,'u1','sudo docker restart web-1',T+300);put.run(T+9000,'u2','sudo docker restart web-1',T+9600);
  const made=[{at:T+5,target:'web-1',incident:'Site',result:'recuperado',seconds:24}];
  assert.deepEqual([a.view(T+9999,made).stats.helped,a.view(T+9999,made).stats.alone,a.view(T+9999).stats.alone],[1,1,2]);
  assert.deepEqual(a.view(T+9999,[{...made[0],result:'falhou'}]).stats.helped,0);
  assert.equal(a.view(T+9999,made).recoveries.length,1);
});
test('Versões · a troca de um container conta uma vez',()=>{
  const swap=(at,a,b)=>[{at,name:'aegis-release-'+a},{at:at+(b==='3'?60:0),name:'aegis-release-'+b}];
  assert.deepEqual(compareReleases({changes:[...swap(T,'1','2'),...swap(T+3600,'2','3')],now:T+DAY}).map(r=>r.name),['aegis-release-3','aegis-release-2']);
});
test('Migrações · correm uma vez, inteiras, e sobrevivem a um rollback',()=>{
  const db=new DatabaseSync(':memory:'),one=['CREATE TABLE a(x INTEGER)'],two=[...one,d=>d.exec('ALTER TABLE a ADD COLUMN y TEXT')];
  assert.deepEqual([migrate(db,'a',one),migrate(db,'a',one),migrate(db,'a',two),migrate(db,'a',one)],[1,1,2,2]);
  assert.throws(()=>migrate(db,'a',[...two,'ALTER TABLE a ADD COLUMN z TEXT','isto não é SQL']));
  assert.equal(db.prepare("SELECT count(*) n FROM pragma_table_info('a')").get().n,2);
  assert.equal(migrate(db,'a',two),2);
});
test('Acessos · guarda a conta sem perder o histórico, e a versão antiga continua a escrever',()=>{
  const db=new DatabaseSync(':memory:');
  db.exec('CREATE TABLE access_v1(seq INTEGER PRIMARY KEY, at INTEGER NOT NULL, kind TEXT NOT NULL)');
  db.prepare('INSERT INTO access_v1(at,kind) VALUES (?,?)').run(T-50,'login');
  const log=audit(db);
  log.add('login',T-40,'Principal');log.add('logout',T-30,'ana');log.add('failed',T-20);
  db.prepare('INSERT INTO access_v1(at,kind) VALUES (?,?)').run(T-10,'login');
  assert.deepEqual(log.snapshot(T,1).events.map(e=>[e.kind,e.who]),[['login',null],['failed',null],['logout','ana'],['login','Principal'],['login',null]]);
  assert.equal(audit(db).snapshot(T,1).logins,3);
});
test('Tráfego · guarda horas fechadas e compara com a mesma hora noutros dias',()=>{
  const db=new DatabaseSync(':memory:'),t=openTraffic(db),hour=Math.floor(T/3600),end=hour*3600+1500;
  const trend=(h,v,n=4)=>Array.from({length:n},(_,k)=>({at:h*3600+900*(k+1),value:v}));
  // Quatro janelas de 15 minutos com 10 pedidos são 40 numa hora. A hora em curso e as leituras estragadas ficam de fora.
  t.record({at:end,end,traffic:[{trend:[...trend(hour-1,10),...trend(hour,99,1),{at:1.5,value:1},{at:end,value:-1}]},{trend:trend(hour-1,7,1)},{error:true}]},T);
  assert.deepEqual(t.rows().map(r=>[r.hour,r.site,r.requests]),[[hour-1,0,40]]);
  t.record({at:end,end,traffic:[{trend:trend(hour-1,99)}]},T);
  assert.equal(t.rows()[0].requests,40,'a mesma leitura não conta duas vezes');
  const day=(d,requests)=>({hour:hour-1-24*d,site:0,requests}),now=hour*3600+60;
  assert.deepEqual([habits([],now)[0].state,habits([day(1,40),day(0,40)],now)[0].state],['unknown','learning']);
  const past=[day(4,100),day(3,130),day(2,110),day(1,900)];
  assert.deepEqual([[day(0,120)],[day(0,400)],[day(0,20)]].map(x=>{const h=habits([...past,...x],now)[0];return [h.usual,h.state];}),[[130,'usual'],[130,'high'],[130,'low']]);
  assert.equal(habits([day(4,1),day(3,1),day(2,1),day(0,9)],now)[0].state,'usual','poucos pedidos não são um pico');
});
test('Escalonamento · só segue a regra e um nome de container válido',()=>{
  const plans=[{uid:'u1',rule:'site',verdict:'faria',action:'sudo docker restart web-1'},{uid:'u2',rule:'dns',verdict:'faria',action:'sudo docker exec pihole pihole enable'},{uid:'u3',rule:'site',verdict:'espera'},{uid:'u4',rule:'tunnel',verdict:'faria',action:'x $(rm)'}];
  assert.deepEqual(asks({plans,recoveries:[{at:T-10,target:'web-1',result:'falhou'},{at:T-10,target:'b',result:'recuperado'},{at:T-9999,target:'c',result:'falhou'}]},T),
    [{key:'u1:site',kind:'site',name:'web-1'},{key:'u2:dns',kind:'dns',name:null},{key:'u4:tunnel',kind:'tunnel',name:null},{key:'falhou:'+(T-10),kind:'falhou',name:'web-1'}]);
  assert.deepEqual(asks({},T),[]);
});
test('Contas · criar, limitar às aplicações, mudar e remover',async()=>{
  const db=new DatabaseSync(':memory:'),p=openPeople(db,()=>T),pw='uma palavra passe comprida';
  const make=x=>p.change({action:'criar',name:'mae',areas:['apps','atmosphere'],apps:['immich'],password:pw,...x}).then(r=>r[0]);
  for(const bad of [{name:'Mãe'},{name:'a'},{name:undefined},{areas:[]},{areas:['vault']},{areas:['core','core']},{apps:['outra']},{apps:'immich'},{password:'curta'},{action:'admin'}])assert.notEqual(await make(bad),200,JSON.stringify(bad));
  assert.deepEqual(p.list(),[]);
  assert.equal(await make({}),200);
  assert.equal(await make({}),409);
  assert.deepEqual(p.list(),[{name:'mae',areas:['atmosphere','apps'],apps:['immich'],mfa:false,created:T}]);
  const hash=()=>db.prepare('SELECT password FROM ac_user').get().password,old=hash();
  assert.ok(!old.includes(pw));
  assert.equal((await p.change({action:'palavra-passe',name:'mae',password:pw}))[0],200);assert.notEqual(hash(),old);
  assert.equal((await p.change({action:'permissoes',name:'mae',areas:['core'],apps:null}))[0],200);
  assert.deepEqual([p.list()[0].areas,p.appsOf('mae')],[['core'],null]);
  db.exec("INSERT INTO ac_app VALUES ('mae','{')");
  assert.deepEqual(p.appsOf('mae'),[],'uma lista estragada não abre tudo');
  assert.equal((await p.change({action:'remover',name:'mae'}))[0],200);
  assert.deepEqual([p.list().length,(await p.change({action:'remover',name:'mae'}))[0],db.prepare('SELECT count(*) n FROM ac_app').get().n],[0,404,0]);
});
test('Registo de alterações · guarda a ação e junta as outras origens',()=>{
  const db=new DatabaseSync(':memory:'),t=openTrail(db);
  t.add(T,'Principal','/api/autonomy/regras/site');t.add(T+1,'Principal','/api/avisos/vistos');t.add(T+2,'Principal','/api/nova');
  assert.deepEqual(t.rows().map(r=>r.what),['Alteração não catalogada','Mudou a regra site']);
  assert.equal(describe('/api/shield/incidents/0a1b2c3d-1111-4222-8333-444455556666/actions'),'Anotou o incidente 0a1b2c3d');
  const all=trail({changes:t.rows(),recoveries:[{at:T+9,target:'web-1',result:'recuperado'}],decisions:[{at:T+5,verdict:'recusa',title:'Site'}],releases:[T+7]});
  assert.deepEqual(all.map(r=>r.kind),['terminal','terminal','autonomy','dashboard','dashboard']);
});
test('Saúde · uma recolha calada, estragada ou por instalar não parecem iguais',()=>{
  const dir=mkdtempSync(join(tmpdir(),'saude-')),put=(f,v)=>writeFileSync(join(dir,f),typeof v==='string'?v:JSON.stringify(v));
  put('docker.json',{at:T-10});put('posture.json',{at:T-9999});put('access.json','{');
  const h=health({shield:dir,edge:dir,perimeter:join(dir,'nada'),reports:join(dir,'nada')},T,{host:T-5,shield:null}),by=n=>h.sources.find(s=>s.name===n).state;
  assert.deepEqual(['Telemetria do servidor','Shield, avaliação dos incidentes','Inventário Docker','Estado do servidor','SSH, sudo e tailnet','Túneis Cloudflare'].map(by),['ok','broken','ok','late','broken','absent']);
  assert.equal(h.late,3);
});
test('Configuração · vai e volta igual, e um ficheiro mau não muda nada',()=>{
  const build=()=>{const db=new DatabaseSync(':memory:'),s=openSettings(db),p=openPortal(db),a=openAutonomy(db);return {db,settings:()=>s,portal:()=>p,autonomy:()=>a};};
  const one=build(),two=build();
  one.settings().change({revision:0,muted:['docker'],quiet:{from:23,to:8},suspended:false,always:['dns']});one.portal().change({revision:0,order:['immich'],favourites:['immich']});
  one.autonomy().change('site',{revision:0,enabled:false,minutes:30,hours:null});
  const file=JSON.parse(JSON.stringify(exportConfig(one,T*1000)));
  assert.equal(importConfig(two,file,two.db),200);
  assert.deepEqual(exportConfig(two,T*1000),file);
  const before=JSON.stringify(exportConfig(two,T*1000));
  for(const bad of [null,{},{...file,schema:2},{...file,settings:{}},{...file,portal:{order:['x'],favourites:[]}},{...file,rules:{site:{enabled:true,minutes:1}}},{...file,settings:{...file.settings,muted:[]},rules:{outra:{}}}])assert.equal(importConfig(two,bad,two.db),400);
  assert.equal(JSON.stringify(exportConfig(two,T*1000)),before);
});
test('Diagnóstico · a sequência junta as camadas por ordem',()=>{
  const row=(id,first,resolved=null)=>({uid:id,id,title:id,first,resolved,state:resolved?'resolved':'active'});
  const s=sequence([row('dns.disabled',T),row('edge.http0',T+60,T+600)],{changes:[{at:T-120,name:'pihole-1'},{at:T-118,name:'pihole-1'},{at:T-9999,name:'velho'}]});
  assert.deepEqual([s.first,s.layers,s.steps.map(x=>x.at-T)],['Docker',['Docker','DNS','Aplicação'],[-120,0,60,600].map((x,i)=>i===0?s.steps[0].at-T:x)]);
  assert.equal(sequence([row('edge.http0',T)]).steps.length,1);
});
test('Vault · etiquetas do Nextcloud, sem as invisíveis',()=>{
  const r=(id,name,see='true')=>`<d:response><d:propstat><d:prop><oc:id>${id}</oc:id><oc:display-name>${name}</oc:display-name><oc:user-visible>${see}</oc:user-visible></d:prop></d:propstat></d:response>`;
  assert.deepEqual(tags('<d:multistatus><d:response><d:href>/x/</d:href></d:response>'+r(2,'Universidade &amp; TAC')+r(1,'Casa')+r(3,'oculta','false')+'</d:multistatus>'),[{id:'1',name:'Casa'},{id:'2',name:'Universidade & TAC'}]);
});
