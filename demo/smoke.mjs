// Teste de integração: servidor verdadeiro, bases verdadeiras e serviços falsos. Corre com: node demo/smoke.mjs
import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';
import {PASSWORD} from './data.mjs';
import {ORIGIN,start} from './start.mjs';

const demo=await start({proxy:false});
let cookie='',done=0;
const call=(path,o={})=>fetch(demo.url+path,{redirect:'manual',...o,headers:{cookie,...o.headers}});
const post=(path,action,body,headers={})=>call(path,{method:'POST',body:JSON.stringify(body),headers:{origin:ORIGIN,'content-type':'application/json','x-aegis-action':action,...headers}});
async function check(name,fn){await fn();done++;console.log('ok',name);}
const get=async path=>{const r=await call(path);assert.equal(r.status,200,path+' '+r.status);return r.json();};
async function until(fn,seconds=100){for(const end=Date.now()+seconds*1000;Date.now()<end;await wait(1000))if(await fn().catch(()=>false))return;throw Error('tempo esgotado');}
try{
  await check('sem sessão, tudo é recusado',async()=>{
    for(const p of ['/api/shield/incidents','/api/shield/servidor','/api/vault/estado','/api/avisos/preferencias','/api/intelligence/periodos'])assert.equal((await call(p)).status,401,p);
    assert.equal((await call('/')).status,303);
  });
  await check('entrar exige a palavra-passe certa e a origem certa',async()=>{
    const login=(password,origin=ORIGIN)=>call('/login',{method:'POST',headers:{origin,'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({password})});
    assert.equal((await login('palavra-errada-aqui')).status,401);
    assert.equal((await login(PASSWORD,'https://outro.invalid')).status,403);
    const r=await login(PASSWORD);
    assert.equal(r.status,303);
    const set=r.headers.get('set-cookie');
    for(const flag of ['__Host-','Secure','HttpOnly','SameSite=Strict'])assert.ok(set.includes(flag),flag);
    cookie=set.split(';')[0];
  });
  await check('cabeçalhos de proteção',async()=>{
    const r=await call('/');
    assert.match(r.headers.get('content-security-policy'),/default-src 'self'.*frame-ancestors 'none'/);
    assert.deepEqual(['x-frame-options','x-content-type-options','referrer-policy','cache-control'].map(h=>r.headers.get(h)),['DENY','nosniff','same-origin','no-store']);
    assert.equal(r.headers.get('x-powered-by'),null);
  });
  await check('aplicação instalável',async()=>{
    const m=await get('/manifest.webmanifest');
    assert.equal(m.display,'standalone');
    for(const i of m.icons)assert.equal((await call(i.src)).headers.get('content-type'),'image/png');
    assert.equal((await call('/sw.js')).status,200);
  });
  await check('o Shield junta as fontes',()=>until(async()=>{const v=await get('/api/shield/incidents');return v.docker.current.items.length===10&&v.edge&&v.access.journal;}));
  await check('tráfego habitual por hora',async()=>{
    await until(async()=>(await get('/api/intelligence/trafego'))[0].hours>=20,40);
    const s=(await get('/api/intelligence/trafego'))[0];
    assert.equal(s.state,'learning');assert.ok(s.latest.requests>0);
  });
  await check('dependências, tempo a correr e recuperações',async()=>{
    const v=await get('/api/intelligence/servicos');
    assert.ok(v.dependencies.length>=9&&v.dependencies.every(n=>n.state==='ok'),JSON.stringify(v.dependencies.filter(n=>n.state!=='ok')));
    assert.equal(v.containers[1].services[0].name,'loja-demo-1');
    assert.equal((await get('/api/autonomy')).recoveries[0].result,'recuperado');
  });
  await check('o Nexus reconhece equipamentos, tipos e um possível duplicado',async()=>{
    await until(async()=>(await get('/api/nexus/inventario')).devices.length>=8);
    const v=await get('/api/nexus/inventario'),by=n=>v.devices.find(d=>d.name===n);
    assert.equal(by('tv-sala').guess,'tv');
    assert.equal(by('tv-sala').state,'confirmada');
    assert.ok(v.duplicates.some(d=>/Mesmo nome/.test(d.why)));
    assert.deepEqual(v.coverage.missing.map(m=>m.name),['impressora-demo']);
    const d=by('tv-sala'),body={revision:d.revision,name:'Televisão',trust:'known',track:true,same:null,alert:false,type:'tv'};
    assert.equal((await post('/api/nexus/dispositivos/'+d.id,'nexus',body,{origin:'https://outro.invalid'})).status,403);
    assert.equal((await post('/api/nexus/dispositivos/'+d.id,'nexus',body)).status,200);
    assert.equal((await post('/api/nexus/dispositivos/'+d.id,'nexus',body)).status,409);
  });
  await check('períodos, disponibilidade e exportação',async()=>{
    const p=await get('/api/intelligence/periodos');
    assert.deepEqual(p.compare.map(c=>c.trust),['boa','boa','parcial']);
    assert.ok(p.profile.ready);
    assert.equal(p.availability[1].services[0].times,4);
    const csv=await (await call('/api/intelligence/metricas.csv')).text();
    assert.ok(csv.split('\r\n').length>1400);
  });
  await check('preferências e manutenção',async()=>{
    const p=await get('/api/avisos/preferencias');
    assert.equal((await post('/api/avisos/preferencias','avisos',{revision:p.revision,muted:['docker'],quiet:{from:23,to:8},suspended:true})).status,200);
    assert.equal((await get('/api/autonomy')).suspended,true);
    assert.equal((await post('/api/avisos/manutencao','avisos',{minutes:30,note:'demonstração'})).status,200);
    assert.equal((await post('/api/avisos/manutencao','avisos',{minutes:30,note:''})).status,409);
    assert.equal((await get('/api/avisos/preferencias')).maintenance.note,'demonstração');
  });
  await check('portal, favoritos e estados',async()=>{
    const p=await get('/api/portal'),by=id=>p.apps.find(a=>a.id===id);
    assert.deepEqual([by('nextcloud').state,by('site0').state,by('pihole').state],['running','up','running']);
    assert.ok(by('site0').share<1);
    const body={revision:p.revision,order:p.apps.map(a=>a.id).reverse(),favourites:['portainer']};
    assert.equal((await post('/api/portal','portal',{...body,favourites:['x']})).status,400);
    const r=await post('/api/portal','portal',body);
    assert.equal((await r.json()).apps[0].id,'portainer');
    assert.equal((await post('/api/portal','portal',body)).status,409);
  });
  await check('Vault: pesquisa, versões, download e pré-visualização sem executar nada',async()=>{
    assert.match((await get('/api/vault/pesquisa?q=nota')).xml,/nota-demo\.txt/);
    assert.doesNotMatch((await get('/api/vault/pesquisa?q=outra')).xml,/nota-demo/);
    assert.equal((await call('/api/vault/pesquisa?q=a')).status,400);
    const file=(path,extra='')=>call('/api/vault/ficheiro?path='+encodeURIComponent(path)+extra),d=await file('Documentos/nota-demo.txt');
    assert.equal(d.headers.get('content-type'),'application/octet-stream');
    assert.match(d.headers.get('content-disposition'),/^attachment; filename="?nota-demo\.txt/);
    assert.match(d.headers.get('content-security-policy'),/default-src 'none'; sandbox/);
    assert.equal(await d.text(),'Uma nota <b>inventada</b>.');
    const v=await file('Documentos/nota-demo.txt','&ver=1');
    assert.match(v.headers.get('content-type'),/^text\/plain/);
    assert.equal((await file('Documentos/foto-demo.png','&ver=1')).headers.get('content-type'),'image/png');
    const pdf=await file('Documentos/relatorio-demo.pdf','&ver=1');
    assert.deepEqual(['content-type','content-disposition','x-frame-options'].map(h=>pdf.headers.get(h)),['application/pdf','inline','SAMEORIGIN']);
    assert.match(pdf.headers.get('content-security-policy'),/default-src 'none'.*frame-ancestors 'self'/);
    assert.match((await file('Documentos/relatorio-demo.pdf')).headers.get('content-disposition'),/^attachment/);
    assert.equal((await file('Documentos/pagina.html','&ver=1')).status,415);
    assert.equal((await file('Documentos/falta.txt')).status,404);
    for(const bad of ['../x','a//b',''])assert.equal((await file(bad)).status,400,bad);
    const [old]=await get('/api/vault/versoes/42');
    assert.equal(await (await file('Documentos/nota-demo.txt','&id=42&versao='+old.id)).text(),'antiga');
    assert.equal((await file('Documentos/nota-demo.txt','&id=42&versao=..')).status,400);
  });
  await check('Vault: um link público ganha fim ou fecha-se, e uma partilha com uma pessoa não se toca',async()=>{
    const links=async()=>(await get('/api/vault/estado')).shares.review,far=new Date(Date.now()+9*86400000).toISOString().slice(0,10);
    assert.deepEqual((await links()).map(l=>[l.id,l.expires]),[['7',null]]);
    assert.equal((await post('/api/vault/partilhas/7','vault',{close:true},{origin:'https://outro.invalid'})).status,403);
    for(const bad of [{},{until:'2020-01-01'},{until:'amanhã'},{until:far,close:true},{close:'sim'}])assert.equal((await post('/api/vault/partilhas/7','vault',bad)).status,400,JSON.stringify(bad));
    assert.equal((await post('/api/vault/partilhas/8','vault',{close:true})).status,404);
    assert.equal((await post('/api/vault/partilhas/7','vault',{until:far})).status,200);
    assert.equal((await links())[0].expires,far);
    assert.equal((await post('/api/vault/partilhas/7','vault',{close:true})).status,200);
    assert.deepEqual(await links(),[]);
    assert.equal((await post('/api/vault/partilhas/7','vault',{close:true})).status,404);
  });
  await check('Vault: pastas novas e etiquetas',async()=>{
    assert.equal((await post('/api/vault/pasta','vault',{path:'Nova'})).status,201);
    assert.equal((await post('/api/vault/pasta','vault',{path:'Documentos'})).status,409);
    for(const path of ['../x','.oculta','a/','',null])assert.equal((await post('/api/vault/pasta','vault',{path})).status,400,String(path));
    assert.equal((await post('/api/vault/pasta','vault',{path:'Nova'},{origin:'https://outro.invalid'})).status,403);
    assert.deepEqual((await (await post('/api/vault/etiquetas/42','vault',{add:'universidade'})).json()).map(t=>t.name),['Universidade']);
    assert.equal((await (await post('/api/vault/etiquetas/42','vault',{add:'Finanças'})).json()).length,2);
    assert.equal((await post('/api/vault/etiquetas/42','vault',{add:'Finanças'})).status,200,'repetir não é um erro');
    assert.match((await get('/api/vault/etiqueta/1')).xml,/nota-demo/);
    assert.deepEqual((await (await post('/api/vault/etiquetas/42','vault',{remove:'1'})).json()).map(t=>t.name),['Finanças']);
    for(const bad of [{},{add:'a/b'},{add:'x',remove:'1'},{remove:'x'}])assert.equal((await post('/api/vault/etiquetas/42','vault',bad)).status,400,JSON.stringify(bad));
  });
  await check('Vault: enviar cria ficheiros novos e nunca substitui',async()=>{
    const put=(path,body,headers={})=>call('/api/vault/ficheiro?path='+encodeURIComponent(path),{method:'PUT',body,headers:{origin:ORIGIN,'content-type':'application/octet-stream','x-aegis-action':'vault',...headers}});
    const big=Buffer.alloc(3*2**20,7);
    assert.equal((await put('Documentos/novo ficheiro.bin',big)).status,201);
    assert.match((await get('/api/vault/ficheiros?path=Documentos')).xml,/novo%20ficheiro\.bin.*3145728/);
    assert.equal((await put('Documentos/novo ficheiro.bin','x')).status,409);
    assert.equal((await put('Documentos/nota-demo.txt','x')).status,409);
    assert.equal((await put('Documentos/a.txt','x',{origin:'https://outro.invalid'})).status,403);
    assert.equal((await put('Documentos/a.txt','x',{'x-aegis-action':'outra'})).status,403);
    assert.equal((await put('Documentos/a.txt','x',{'content-type':'text/plain'})).status,415);
    for(const bad of ['','../a.txt','Documentos/.htaccess','Documentos/a?.txt','Documentos/fim.'])assert.equal((await put(bad,'x')).status,400,bad);
  });
  await check('capacidade, calendário, extensões e consumo',async()=>{
    const c=await get('/api/intelligence/capacidade');
    assert.equal(c.forecast.state,'ready');
    assert.ok(c.databases[0].perMonth>150*2**20&&c.disks[0].name==='sda'&&c.hardware.threads===8);
    const a=await get('/api/autonomy/agenda');
    assert.ok(a.tasks.some(t=>t.id==='copy'&&t.state==='ok')&&a.releases.length===2);
    const [e]=await get('/api/shield/extensoes');
    assert.equal(e.items.length,2);assert.equal(e.stale,false);
    assert.deepEqual((await get('/api/servidor/frota')).machines.map(m=>m.state),['ok','review','unknown']);
    assert.ok((await get('/api/servidor/dashboard')).areas.some(x=>x.name==='vault'));
  });
  await check('um módulo desligado deixa de responder',async()=>{
    const p=await get('/api/avisos/preferencias'),send=(revision,off)=>post('/api/avisos/preferencias','avisos',{revision,muted:p.muted,quiet:p.quiet,suspended:p.suspended,off});
    assert.equal((await send(p.revision,['vault'])).status,200);
    assert.deepEqual((await get('/api/modulos')).off,['vault']);
    for(const u of ['/api/vault/estado','/API/Vault/estado','/api/vault/ficheiro?path=x'])assert.equal((await call(u)).status,404,u);
    assert.equal((await call('/api/servidor')).status,200);
    assert.equal((await send(p.revision+1,[])).status,200);
    assert.equal((await call('/api/vault/estado')).status,200);
  });
  await check('as restantes áreas respondem',async()=>{
    for(const p of ['/api/eu','/api/vault/estado','/api/vault/ficheiros','/api/vault/atividade','/api/pihole','/api/atmosphere/24h','/api/atmosphere/7d','/api/atmosphere/90d','/api/room-device','/api/servidor/historico?range=7d','/api/servidor/recovery','/api/shield/servidor','/api/avisos','/api/intelligence','/api/ensaios'])await get(p);
  });
  await check('caminhos perigosos são recusados',async()=>{
    for(const p of ['/api/vault/ficheiros?path=../segredo','/api/vault/ficheiros?path=a/%2e%2e/b'])assert.equal((await call(p)).status,400,p);
    assert.equal((await call('/api/ensaios/..%2f..%2fetc')).status,404);
    assert.equal((await call('/api/intelligence/relatorios/diario/..%2fx')).status,404);
  });
  await check('API versionada, com as mesmas permissões',async()=>{
    const r=await call('/api/v1/modulos');
    assert.equal(r.status,200);assert.equal(r.headers.get('x-aegis-api'),'1');
    assert.equal((await call('/api/v1/servidor',{headers:{cookie:''}})).status,401);
    assert.equal((await call('/api/v1/../v1/vault/ficheiros?path=../x')).status,400);
  });
  await check('silenciar um serviço',async()=>{
    const p=await get('/api/avisos/preferencias');
    assert.ok(p.services['container:loja-demo-1']&&p.services['site:0']);
    const r=await post('/api/avisos/preferencias','avisos',{revision:p.revision,muted:p.muted,quiet:p.quiet,suspended:p.suspended,services:['container:loja-demo-1']});
    assert.deepEqual((await r.json()).silent,['container:loja-demo-1']);
  });
  await check('contas criadas no dashboard: confirmação, aplicações escolhidas e remoção imediata',async()=>{
    const guest='convidada muito especial',make=(extra={})=>post('/api/contas','contas',{action:'criar',name:'mae',areas:['apps'],apps:['nextcloud'],password:guest,confirm:PASSWORD,...extra});
    assert.equal((await make({confirm:'palavra-errada-aqui'})).status,403);
    assert.equal((await make({areas:['vault']})).status,400);
    const made=await (await make()).json();
    assert.deepEqual(made.accounts.map(a=>[a.name,a.areas,a.apps]),[['mae',['apps'],['nextcloud']]]);
    const r=await call('/login',{method:'POST',headers:{origin:ORIGIN,cookie:'','content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({user:'mae',password:guest})}),own={headers:{cookie:r.headers.get('set-cookie').split(';')[0]}};
    const seen=await (await call('/api/portal',own)).json();
    assert.deepEqual([seen.fixed,seen.apps.map(a=>a.id)],[true,['nextcloud']]);
    for(const p of ['/api/nexus/inventario','/api/link/dispositivos','/api/contas','/api/alteracoes','/api/configuracao','/api/vault/estado'])assert.equal((await call(p,own)).status,403,p);
    assert.equal((await post('/api/contas','contas',{action:'remover',name:'mae',confirm:PASSWORD})).status,200);
    assert.equal((await call('/api/portal',own)).status,401);
  });
  await check('registo de alterações, saúde e configuração',async()=>{
    const rows=await get('/api/alteracoes');
    assert.ok(rows.some(r=>r.who==='Principal'&&r.what==='Mudou uma conta')&&rows.some(r=>r.kind==='terminal'));
    assert.ok(!JSON.stringify(rows).includes('mae'));
    const h=await get('/api/servidor/saude');
    assert.ok(h.sources.length>=11);assert.deepEqual(h.sources.filter(s=>s.state==='broken'),[]);
    const file=await get('/api/configuracao');
    assert.equal((await post('/api/configuracao','configuracao',file)).status,200);
    assert.equal((await post('/api/configuracao','configuracao',{...file,schema:9})).status,400);
  });
  await check('terminar as outras sessões',async()=>{
    const r=await call('/login',{method:'POST',headers:{origin:ORIGIN,cookie:'','user-agent':'Mozilla/5.0 (Windows NT 10.0) Firefox/140.0','content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({password:PASSWORD})});
    const other=r.headers.get('set-cookie').split(';')[0];
    assert.equal((await call('/api/eu',{headers:{cookie:other}})).status,200);
    const list=await get('/api/sessoes');
    assert.deepEqual(list.map(s=>[s.current,s.device]).at(-1),[false,'Firefox em Windows']);
    assert.equal((await post('/api/sessoes/terminar','outra',{})).status,403);
    assert.equal((await post('/api/sessoes/terminar','sessoes',{})).status,200);
    assert.equal((await call('/api/eu',{headers:{cookie:other}})).status,401);
    assert.equal((await call('/api/eu')).status,200);
  });
  await check('sair termina a sessão',async()=>{
    assert.equal((await call('/logout',{method:'POST',headers:{origin:ORIGIN}})).status,303);
    assert.equal((await call('/api/eu')).status,401);
  });
  console.log(`${done} verificações de integração, sem falhas.`);
}catch(error){console.error('FALHOU:',error.message);process.exitCode=1;}
finally{demo.stop();}
