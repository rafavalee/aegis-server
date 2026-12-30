// Só serve para dizer que não há ligação. Não guarda páginas, respostas nem dados: tudo o que é privado fica no servidor.
const OFFLINE=`<!doctype html><html lang="pt-PT"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>AEGIS · Sem ligação</title>
<style>body{margin:0;display:grid;place-items:center;min-height:100dvh;background:#0d0e12;color:#f1f0ee;font:16px/1.5 system-ui}main{padding:24px;max-width:420px}a{color:#b4a4d6}</style>
<main><h1>Sem ligação ao AEGIS</h1><p>Confirma que o Tailscale está ligado neste dispositivo e que o servidor está acessível.</p><a href="/">Tentar outra vez</a></main></html>`;
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('fetch',e=>{
  if(e.request.mode!=='navigate')return;
  e.respondWith(fetch(e.request).catch(()=>new Response(OFFLINE,{status:503,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}})));
});
