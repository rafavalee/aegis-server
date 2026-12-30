// Pi-hole, Nextcloud e coletor do Atmosphere falsos, só em 127.0.0.1. Respondem o mínimo de que o dashboard precisa.
import http from 'node:http';
const json=(r,v,code=200)=>{r.writeHead(code,{'content-type':'application/json'});r.end(JSON.stringify(v));};
const DAY=86400;
const warmth=t=>Math.round(10*(21+2.5*Math.cos(2*Math.PI*((t%DAY)/3600-16)/24)))/10;

function pihole(q,r){
  const u=q.url.split('?')[0],now=Math.floor(Date.now()/1000),slot=Math.floor(now/600)*600;
  const answers={'/api/auth':{session:{valid:true,sid:'demo'}},'/api/dns/blocking':{blocking:'enabled',timer:null},'/api/network/devices':{devices:[]},
    '/api/stats/summary':{queries:{total:18240,blocked:3120,percent_blocked:17.1,unique_domains:912,cached:6400,forwarded:8700,frequency:0.2,types:{A:11000,AAAA:7240},status:{FORWARDED:8700,CACHE:6400,GRAVITY:3120},replies:{IP:15000}},clients:{active:5,total:7},gravity:{domains_being_blocked:131000,last_update:now-2*DAY}},
    '/api/history':{history:Array.from({length:144},(_,i)=>({timestamp:slot-(144-i)*600,total:60+i%40,blocked:8+i%9,cached:20,forwarded:30}))},
    '/api/history/clients':{clients:{'192.0.2.20':{name:'portatil-demo'}},history:[]},'/api/stats/top_domains':{domains:[{domain:'exemplo.pt',count:420},{domain:'example.org',count:210}]},
    '/api/stats/top_clients':{clients:[{ip:'192.0.2.20',name:'portatil-demo',count:9000}]},'/api/stats/upstreams':{upstreams:[{ip:'192.0.2.53',name:'dns-demo',port:53,count:8700}]},'/api/queries':{queries:[]}};
  return u in answers?json(r,answers[u]):json(r,{},404);
}
const NOTE='<d:getcontentlength>26</d:getcontentlength><d:getlastmodified>Tue, 29 Dec 2026 10:00:00 GMT</d:getlastmodified><oc:fileid>42</oc:fileid>';
// Um PDF de uma página, escrito à mão. A tabela de posições fica de fora e os leitores refazem-na.
const PDF=Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj\n4 0 obj<</Length 52>>stream\nBT /F1 18 Tf 30 100 Td (Relatorio inventado) Tj ET  \nendstream endobj\n5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF');
const marks={list:[{id:'1',name:'Universidade'}],on:new Set()};
const link={open:true,until:null};
const PIXEL=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkqPhfDwAEhQGAhKmMIQAAAABJRU5ErkJggg==','base64');
export const sent=new Map();
function nextcloud(q,r){
  const u=q.url,entry=(name,folder,extra='')=>`<d:response><d:href>/remote.php/dav/files/demo/${name}</d:href><d:propstat><d:prop><d:resourcetype>${folder?'<d:collection/>':''}</d:resourcetype>${extra}</d:prop></d:propstat></d:response>`;
  const multi=body=>{r.writeHead(207,{'content-type':'application/xml'});r.end('<?xml version="1.0"?><d:multistatus xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns">'+body+'</d:multistatus>');};
  if(q.method==='SEARCH'){let b='';q.on('data',c=>b+=c).on('end',()=>multi(/nota/i.test(b)?entry('Documentos/nota-demo.txt',false,NOTE):''));return;}
  if(u.includes('/systemtags')){
    const [,file,id]=/relations\/files\/(\d+)\/(\d*)$/.exec(u)??[],show=list=>multi(list.map(t=>`<d:response><d:propstat><d:prop><oc:id>${t.id}</oc:id><oc:display-name>${t.name}</oc:display-name><oc:user-visible>true</oc:user-visible></d:prop></d:propstat></d:response>`).join(''));
    if(q.method==='PROPFIND')return show(file?marks.list.filter(t=>marks.on.has(t.id)):marks.list);
    if(q.method==='POST'){let t='';q.on('data',c=>t+=c).on('end',()=>{marks.list.push({id:String(marks.list.length+1),name:JSON.parse(t).name});r.writeHead(201);r.end();});return;}
    if(q.method==='PUT'){r.writeHead(marks.on.has(id)?409:201);marks.on.add(id);return r.end();}
    if(q.method==='DELETE'){r.writeHead(marks.on.delete(id)?204:404);return r.end();}
  }
  if(q.method==='MKCOL'){const name=decodeURIComponent(u.split('/').at(-1));if(name==='Documentos'){r.writeHead(405);return r.end();}r.writeHead(201);return r.end();}
  if(q.method==='REPORT'){return multi(marks.on.size?entry('Documentos/nota-demo.txt',false,NOTE):'');}
  if(u.startsWith('/remote.php/dav/versions/demo/versions/42')){
    if(q.method==='GET'){r.writeHead(200,{'content-length':'6'});return r.end('antiga');}
    return multi(`<d:response><d:href>/remote.php/dav/versions/demo/versions/42/</d:href></d:response><d:response><d:href>/remote.php/dav/versions/demo/versions/42/${Math.floor(Date.now()/1000)-DAY}</d:href><d:propstat><d:prop><d:getcontentlength>6</d:getcontentlength></d:prop></d:propstat></d:response>`);
  }
  if(q.method==='PUT'&&u.includes('/dav/files/')){
    const name=decodeURIComponent(u.split('/').at(-1));let n=0;
    if(q.headers['if-none-match']!=='*')return json(r,{},400);
    if(name==='nota-demo.txt'||sent.has(name)){r.writeHead(412);return r.end();}
    q.on('data',c=>{n+=c.length;}).on('end',()=>{sent.set(name,n);r.writeHead(201);r.end();});return;
  }
  if(q.method==='GET'&&u.includes('/dav/files/')){
    const body=u.endsWith('/nota-demo.txt')?Buffer.from('Uma nota <b>inventada</b>.'):u.endsWith('/foto-demo.png')?PIXEL:u.endsWith('/relatorio-demo.pdf')?PDF:null;
    if(!body)return json(r,{},404);
    r.writeHead(200,{'content-length':body.length,'content-type':'text/html'});return r.end(body);
  }
  if(u.includes('/dav/files/')){
    r.writeHead(207,{'content-type':'application/xml'});
    const inside=u.includes('Documentos')?entry('Documentos/',true)+entry('Documentos/relatorio-demo.pdf',false,'<d:getcontentlength>20480</d:getcontentlength>')+entry('Documentos/nota-demo.txt',false,NOTE)+entry('Documentos/foto-demo.png',false,`<d:getcontentlength>${PIXEL.length}</d:getcontentlength>`)+[...sent].map(([n,b])=>entry('Documentos/'+encodeURIComponent(n),false,`<d:getcontentlength>${b}</d:getcontentlength>`)).join(''):entry('',true)+entry('Documentos/',true)+entry('Fotografias/',true);
    return r.end('<?xml version="1.0"?><d:multistatus xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns">'+(q.headers.depth==='0'?entry('',true,'<d:quota-used-bytes>5368709120</d:quota-used-bytes><d:quota-available-bytes>42949672960</d:quota-available-bytes>'):inside)+'</d:multistatus>');
  }
  if(u.startsWith('/status.php'))return json(r,{installed:true,maintenance:false,needsDbUpgrade:false,versionstring:'35.0.3'});
  if(u.includes('/shares')){
    const one={id:'7',share_type:3,path:'/Documentos/relatorio-demo.pdf',password:null,share_with:null,expiration:link.until},person={id:'8',share_type:0,path:'/Fotografias',share_with:'amiga'};
    const id=/\/shares\/(\d+)/.exec(u)?.[1],list=[...link.open?[one]:[],person],found=id?list.filter(x=>x.id===id):list;
    if(id&&!found.length)return json(r,{ocs:{data:[]}},404);
    if(q.method==='DELETE'){link.open=false;return json(r,{ocs:{data:[]}});}
    if(q.method==='PUT'){let t='';q.on('data',c=>t+=c).on('end',()=>{link.until=new URLSearchParams(t).get('expireDate')+' 00:00:00';json(r,{ocs:{data:[]}});});return;}
    return json(r,{ocs:{data:found}});
  }
  if(u.includes('/activity'))return json(r,{ocs:{data:[{activity_id:1,datetime:new Date().toISOString(),subject:'Criaste relatorio-demo.pdf'}]}});
  return json(r,{},404);
}
function atmosphere(q,r){
  const now=Math.floor(Date.now()/1000),spans={'/history/24h':[60,DAY],'/history/7d':[900,7*DAY],'/history/90d':[DAY,20*DAY]};
  if(q.url==='/status')return json(r,{state:'online',subscribed:true,ageSeconds:8,latest:{ts:now-8,t:warmth(now),h:52,adc:1900,rssi:-58,uptime:86400}});
  if(q.url==='/device')return json(r,{version:2,values:[1,70,5,7,23,7,18,26,35,65,0,0,0,4095],applied:[1,70,5,7,23,7,18,26,35,65,0,0,0,4095],confirmed:true,firmware:'13.8',display:1,raw:1900,last:now-8,connected:true});
  if(q.url in spans){
    const [interval,length]=spans[q.url],first=Math.ceil((now-length)/interval)*interval,rows=[];
    for(let t=first;t<=now;t+=interval){const n=Math.max(1,Math.round(interval/30));rows.push({minuteUTC:t,t:warmth(t),h:52,lightPct:46,valid:n,total:n});}
    return json(r,{interval,rows});
  }
  return json(r,{},404);
}
export async function services(){
  const all=await Promise.all([[8082,pihole],[8080,nextcloud],[8123,atmosphere]].map(([port,handler])=>new Promise((ok,fail)=>{
    const s=http.createServer(handler);s.once('error',fail);s.listen(port,'127.0.0.1',()=>ok(s));
  })));
  return ()=>all.forEach(s=>{s.close();s.closeAllConnections();});
}
