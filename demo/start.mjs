// Demonstração completa no teu PC, sem servidor, Docker nem dados verdadeiros.
//   cd dashboard && npm ci && npm run build && cd .. && node demo/start.mjs
import http from 'node:http';
import net from 'node:net';
import {spawn} from 'node:child_process';
import {existsSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {PASSWORD,refresh,seed} from './data.mjs';
import {services} from './services.mjs';

const PORT=8111,PUBLIC=8460;
export const ORIGIN='https://demo.invalid';
export async function start({proxy=true,origin=ORIGIN}={}){
  // Num servidor verdadeiro, as portas e as pastas são as da produção.
  if(existsSync('/var/lib/aegis-shield'))throw Error('Este computador parece ter o AEGIS instalado. Usa a demonstração noutra máquina.');
  const dashboard=fileURLToPath(new URL('../dashboard',import.meta.url));
  if(!existsSync(join(dashboard,'dashboard/dist/index.html')))throw Error('Corre primeiro, na pasta dashboard: npm ci e npm run build');
  const base=mkdtempSync(join(tmpdir(),'aegis-demo-')),closers=[];
  const stop=()=>{while(closers.length)closers.pop()();rmSync(base,{recursive:true,force:true});};
  try{
    await seed(base);
    closers.push(await services());
    const timer=setInterval(()=>refresh(base),30000);closers.push(()=>clearInterval(timer));
    const child=spawn(process.execPath,['--no-warnings','dashboard/server.mjs'],{cwd:dashboard,stdio:['ignore','inherit','inherit'],env:{...process.env,AEGIS_PORT:String(PORT),AEGIS_BIND:'127.0.0.1',AEGIS_ORIGIN:origin,
      AEGIS_ENSAIOS:join(base,'ensaios'),AEGIS_REPORT_DIR:join(base,'reports'),AEGIS_HOST_HISTORY:join(base,'history/host.sqlite'),AEGIS_SHIELD_DB:join(base,'history/shield.sqlite'),
      AEGIS_AUTH_FILE:join(base,'secrets/aegis.hash'),AEGIS_SECRETS_DIR:join(base,'secrets'),AEGIS_EDGE_DIR:join(base,'edge'),AEGIS_SHIELD_DIR:join(base,'shield'),AEGIS_PERIMETER_DIR:join(base,'perimeter')}});
    closers.push(()=>child.kill());
    for(let i=0;;i++){
      if(child.exitCode!==null)throw Error('O dashboard não arrancou.');
      if(await fetch(`http://127.0.0.1:${PORT}/login`).then(r=>r.ok,()=>false))break;
      if(i>60)throw Error('O dashboard não respondeu.');
      await new Promise(r=>setTimeout(r,250));
    }
    if(proxy){
      // O dashboard só aceita pedidos vindos do seu endereço HTTPS. Em localhost, este intermediário faz essa troca.
      const front=http.createServer((q,r)=>{
        const headers={...q.headers};if(headers.origin)headers.origin=ORIGIN;
        const up=http.request({host:'127.0.0.1',port:PORT,method:q.method,path:q.url,headers},a=>{const h={...a.headers};delete h['content-security-policy'];r.writeHead(a.statusCode,h);a.pipe(r);});
        up.on('error',()=>{r.statusCode=502;r.end();});q.pipe(up);
      });
      front.on('upgrade',(q,s)=>{
        const c=net.connect(PORT,'127.0.0.1',()=>{c.write(`GET ${q.url} HTTP/1.1\r\n`+Object.entries({...q.headers,origin:ORIGIN}).map(([k,v])=>k+': '+v).join('\r\n')+'\r\n\r\n');s.pipe(c).pipe(s);});
        c.on('error',()=>s.destroy());s.on('error',()=>c.destroy());
      });
      await new Promise((ok,fail)=>{front.once('error',fail);front.listen(PUBLIC,'127.0.0.1',ok);});
      closers.push(()=>{front.close();front.closeAllConnections();});
    }
    return {base,stop,url:`http://127.0.0.1:${PORT}`,open:`http://localhost:${PUBLIC}`};
  }catch(error){stop();throw error;}
}
if(import.meta.url===pathToFileURL(process.argv[1]).href){
  try{
    const demo=await start();
    console.log(`\nDemonstração em ${demo.open}\nPalavra-passe: ${PASSWORD}\nTodos os dados são inventados. Ctrl+C termina e apaga tudo.\n`);
    for(const s of ['SIGINT','SIGTERM'])process.on(s,()=>{demo.stop();process.exit(0);});
  }catch(error){console.error(error.code==='EADDRINUSE'?'Uma das portas 8080, 8082, 8111, 8123 ou 8460 está ocupada.':error.message);process.exit(1);}
}
