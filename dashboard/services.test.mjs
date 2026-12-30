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
