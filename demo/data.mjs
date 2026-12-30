// Dados inventados para a demonstração e para os testes de integração. Nenhum valor vem de uma instalação verdadeira.
import {DatabaseSync} from 'node:sqlite';
import {mkdirSync,renameSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {passwordHash} from '../dashboard/dashboard/password.mjs';
import {createHostHistory} from '../dashboard/dashboard/host-history.mjs';
import {openInventory} from '../dashboard/dashboard/inventory.mjs';
import {openDiary} from '../dashboard/dashboard/diary.mjs';
import {openCapacity} from '../dashboard/dashboard/capacity.mjs';
import {openServices} from '../dashboard/dashboard/services.mjs';
import {SITE_CONTAINERS} from '../dashboard/dashboard/site.mjs';

export const PASSWORD='demonstracao-aegis';
const HOUR=3600,DAY=86400,ref=n=>String(n).repeat(12).slice(0,12);
const put=(file,value)=>{writeFileSync(file+'.tmp',JSON.stringify(value));renameSync(file+'.tmp',file);};
// Sempre os mesmos números: uma demonstração tem de se poder repetir.
const wave=n=>(Math.sin(n*12.9898)*43758.5453%1+1)%1;

export async function seed(base,now=Math.floor(Date.now()/1000)){
  for(const d of ['edge','shield','shield/extensoes','perimeter','reports','secrets','history','ensaios'])mkdirSync(join(base,d),{recursive:true,mode:0o700});
  writeFileSync(join(base,'secrets/aegis.hash'),await passwordHash(PASSWORD)+'\n',{mode:0o600});
  writeFileSync(join(base,'secrets/pihole'),'demo\n');writeFileSync(join(base,'secrets/nextcloud'),'demo\ndemo\n');
  const history=createHostHistory(join(base,'history/host.sqlite'));
  for(let t=now-8*DAY+HOUR;t<now;t+=300){
    const h=new Date(t*1000).getUTCHours(),busy=h===4?35:h>8&&h<23?12:5;
    history.record({measuredAt:new Date(t*1000).toISOString(),cpuPercent:busy+4*wave(t),memory:{used:(2.4+0.4*wave(t+1))*1024**3},disk:{free:(320+(now-t)/DAY*0.3)*1024**3},temperature:42+busy/4});
  }
  history.close();
  const host=new DatabaseSync(join(base,'history/host.sqlite')),hour=host.prepare('INSERT OR IGNORE INTO host_hours VALUES (?,?,?,?,?,120)');
  for(let i=9*24;i<60*24;i++){const n=Math.floor(now/HOUR)-i,h=((n%24)+24)%24;hour.run(n,(h===4?35:h>8&&h<23?11:5)+3*wave(n),2.3+0.3*wave(n),320+i/24*0.3,43+2*wave(n));}
  host.close();
  const db=new DatabaseSync(join(base,'history/shield.sqlite'));
  db.exec('PRAGMA journal_mode=WAL');openInventory(db);openDiary(db);
  db.exec(`CREATE TABLE IF NOT EXISTS shield_days(day INTEGER PRIMARY KEY, opened INTEGER, closed INTEGER, urgent INTEGER, peak INTEGER, slots INTEGER, gaps INTEGER, slot INTEGER, incomplete INTEGER) STRICT`);
  db.prepare('INSERT INTO nx_start VALUES (1,?)').run(now-40*DAY);
  const day=Math.floor(now/DAY)*DAY;
  for(let i=1;i<=40;i++)db.prepare('INSERT INTO shield_days VALUES (?,?,?,?,?,288,0,0,0)').run(day-i*DAY,i%4,i%4,i%9===0?1:0,1+i%3);
  for(let i=1;i<=20*24;i++)db.prepare('INSERT INTO nx_count VALUES (?,60,?,?,60)').run(Math.floor(now/HOUR)-i,60*(2+i%5),3+i%5);
  const episode=db.prepare('INSERT INTO iq_episode VALUES (?,?,?,?,?,?,?)');
  for(const [i,age] of [2,9,16,23].entries()){
    const t=now-age*DAY;
    episode.run('demo-t'+i,'cf.tunnel.demo','Túnel de demonstração · degradado','Confirma o conector.','urgent',t,t+1500);
    episode.run('demo-h'+i,'edge.http0','exemplo.pt · Resposta inesperada','Confirma a aplicação.','urgent',t+60,t+1440);
  }
  openCapacity(db);
  for(let i=1;i<=60;i++){
    const d=Math.floor(now/DAY)-i,put=(name,bytes)=>db.prepare('INSERT INTO cp_size VALUES (?,?,?)').run(d,name,Math.round(bytes));
    put('nextcloud-db-1',(900-i*6)*2**20);put('loja-demo-1',(120-i*0.2)*2**20);put('AEGIS, histórico',(40-i*0.5)*2**20);
    db.prepare('INSERT INTO cp_disk VALUES (?,?,?,?,?,?)').run(d,'sda',9000-i*24,3,0,34+i%5);
  }
  const change=db.prepare('INSERT INTO iq_change VALUES (?,?)');
  change.run(now-3*DAY,'aegis-release-demo-1');change.run(now-3600,'aegis-release-demo-2');
  openServices(db);
  const ran=db.prepare('INSERT INTO sv_day VALUES (?,?,?,1440)');
  for(let d=1;d<=21;d++)for(const [name,lost] of [['nextcloud-app-1',d===6?18:0],['nextcloud-db-1',0],['pihole-pihole-1',d===12?4:0],['loja-demo-1',d%9===0?31:0],['aegis-dashboard',1]])ran.run(Math.floor(now/DAY)-d,name,1440-lost);
  db.close();
  refresh(base,now);
}

// Os coletores verdadeiros escrevem a cada minuto. Aqui, uma função faz o mesmo.
export function refresh(base,now=Math.floor(Date.now()/1000)){
  const at=now,item=(n,ip,name,vendor,o={})=>({ref:ref(n),end:'0'+n,private:false,vendor,ips:[ip],confirmed:0,seen:0,name,...o});
  put(join(base,'edge/nexus.json'),{at,scan:at,devices:[item(1,'192.0.2.1','router','Exemplo Redes',{gateway:true}),item(2,'192.0.2.10',null,'Exemplo PC',{self:true}),
    item(3,'192.0.2.20','portatil-demo','Exemplo PC'),item(4,'192.0.2.30','tv-sala','Exemplo TV'),item(5,'192.0.2.40','Galaxy-Demo','',{private:true,vendor:null,confirmed:9*HOUR,seen:8*HOUR}),
    item(6,'192.0.2.41','Galaxy-Demo','',{private:true,vendor:null})]});
  put(join(base,'edge/router.json'),{at:at-HOUR,devices:[{ref:ref(3),end:'03',name:'portatil-demo',link:'Cabo'},{ref:ref(4),end:'04',name:'tv-sala',link:'Wi-Fi 5 GHz'},{ref:ref(7),end:'07',name:'impressora-demo',link:'Wi-Fi 2,4 GHz'}]});
  put(join(base,'edge/access.json'),{at,journal:{unverified:0,partial:false,recent:0,totals:{sshOK:2,sshFail:1,sudoOpen:3,sudoFail:0},events:[[at-600,'sshOK'],[at-900,'sudoOpen'],[at-7200,'sshFail']]},
    tail:{peers:[{ref:'abcdefabcdef',online:true,first:at-90*DAY,host:'portatil-demo'},{ref:'fedcbafedcba',online:false,first:at-60*DAY,host:'telemovel-demo'}],changes:[]}});
  const stats={n:288,ok:287,mean:110,p50:98,p95:190},counts={codes:{200:4100,404:80},requests:4180,bytes:52e6,e4:80,e5:0};
  const probe=(expected,i)=>({code:expected,ms:90+i*12,expected,failures:0,series:Array(24).fill(expected),stats,previous:stats,timeline:Array.from({length:288},(_,k)=>[at-(288-k)*300,expected,80+Math.round(60*wave(k+i))])});
  const traffic=i=>({day:counts,previous:counts,recent:{codes:{200:38+i},requests:38+i,bytes:4e5,e4:0,e5:0},baseline:40,spike:false,trend:Array.from({length:96},(_,k)=>({at:at-300-(96-k)*900,value:20+Math.round(50*wave(k*3+i))}))});
  put(join(base,'edge/report.json'),{at,end:at-300,geo:[{PT:3200,ES:310,BR:120},{PT:40},{PT:900,FR:60}],probes:[probe(200,0),probe(404,1),probe(200,2)],traffic:[0,1,2].map(traffic),
    waf:[{total:21,previous:18,actions:{block:15,managed_challenge:6},limitReached:false},{total:3,previous:4,actions:{log:3},limitReached:false}],telegram:'off'});
  put(join(base,'edge/notifications.json'),{at,state:'ready',count:12,last:Math.floor(at/DAY)*DAY,daily:true,digest:null});
  const names=['nextcloud-app-1','nextcloud-db-1','nextcloud-redis-1','pihole-pihole-1','portainer-portainer-1','loja-demo-1'];
  // O conector e os sites também correm, para o quadro de dependências ter tudo o que precisa.
  const running=[...names,'demo-tunnel-1',...SITE_CONTAINERS.map(r=>r.source.slice(1).replaceAll('\\','')+'-1')];
  put(join(base,'shield/recuperacoes.json'),{schema:1,items:[{at:at-30*HOUR,target:'loja-demo-1',incident:'Site sem resposta',result:'recuperado',seconds:24}]});
  put(join(base,'shield/docker.json'),{at,items:running.map(name=>({name,privileged:false,socket:name.startsWith('portainer'),readonly:name.startsWith('loja'),network:'other',user:'custom',restart:'unless-stopped'}))});
  const check=(id,area,level,text,how=null)=>({id,area,level,text,how});
  put(join(base,'shield/posture.json'),{schema:1,at,checks:[check('disk.space','Armazenamento','ok','Disco do sistema a 24%, 320 GiB livres'),check('disk.sda','Armazenamento','ok','Saúde de sda: sem erros'),
    check('user.login','Contas','ok','Só a conta aegis pode iniciar sessão'),check('ssh.root','SSH','ok','Recusa entradas de root'),check('ufw','Firewall','ok','UFW ativo'),check('net.fixed','Rede','review','Endereço dado pelo router. Só é permanente com uma reserva','Reserva o IP do servidor na página do router')],
    networks:[{name:'nextcloud_default',containers:names.slice(0,3)},{name:'loja_default',containers:['loja-demo-1']}],
    containers:names.map((name,i)=>({name,writable:i===4?1:0,readonly:i===5,caps:[],locked:i===5,pinned:i===5,restarts:i===3?1:0,version:['35.0.3','11.8.5','8.4.0',null,'2.33.5','1.4.0'][i],days:20+i*9})),storage:[{name:'nextcloud-db-1',bytes:900*2**20},{name:'loja-demo-1',bytes:120*2**20},{name:'AEGIS, histórico',bytes:40*2**20}],
    disks:[{name:'sda',hours:9000,wear:3,bad:0,temperature:36}],docker:[{kind:'Imagens',bytes:18e9,free:6e9},{kind:'Volumes',bytes:4e9,free:0}],
    hardware:{model:'Portátil de demonstração',cpu:'Processador de exemplo',threads:8,memory:8*2**30,system:'Debian GNU/Linux 13 (trixie)',kernel:'6.12',drives:[{name:'sda',bytes:512e9,kind:'SSD'}]},
    secrets:[{name:'Telegram',days:9},{name:'Pi-hole, aplicação',days:27}]});
  const other=(cpu,free,o)=>({schema:1,at,cpu,memory:{total:16*2**30,used:5*2**30},disk:{total:500*2**30,free:free*2**30},temperature:44,uptime:12*DAY,threads:8,system:'Debian GNU/Linux 13 (trixie)',kernel:'6.12',failed:0,reboot:false,...o});
  put(join(base,'shield/frota.json'),{schema:1,at,machines:[{name:'lab',error:null,data:other(6,300)},{name:'backup',error:null,data:other(2,30,{reboot:true})},{name:'pc-antigo',error:'Sem ligação',data:null}]});
  put(join(base,'shield/extensoes/exemplo.json'),{schema:1,name:'Extensão de exemplo',at,every:300,items:[{level:'ok',text:'Tudo como esperado'},{level:'review',text:'Um ponto para rever',how:'O comando que confirma'}]});
  put(join(base,'reports/recovery.json'),{measured:at,timer:true,result:'success',count:2,snapshots:[{id:'aaaaaaaa',at:at-6*HOUR,full:true},{id:'bbbbbbbb',at:at-30*HOUR,full:true}],archive:{published:at-6*HOUR,bytes:48e6,digest:'a'.repeat(64),verified:true}});
  put(join(base,'reports/cherie-pc.json'),{at:at-3*HOUR,digest:'a'.repeat(64)});
}
