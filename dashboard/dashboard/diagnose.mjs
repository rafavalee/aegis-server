// V15 · Diagnóstico assistido. Junta provas a favor e contra cada causa possível.
// Não prova causas: ordena hipóteses, mostra em que se baseiam e o que falta verificar.
const MINUTE=60,WINDOW=5*MINUTE,BEFORE=10*MINUTE;
const HOSTS=3;
const clock=t=>new Date(t*1000).toLocaleTimeString('pt-PT',{hour:'2-digit',minute:'2-digit',timeZone:'Europe/Lisbon'});
const rule=id=>id.replace(/^(cf\.tunnel|access\.peer|access\.lost|docker\.(?:socket|privileged))\..*$/,'$1');
const container=name=>/^aegis-(release|preview)-/.test(name)?'dashboard AEGIS':name;
const list=a=>a.length<2?a[0]??'':a.slice(0,-1).join(', ')+' e '+a.at(-1);

// Um grupo começa com o primeiro incidente e aceita os que abrem até cinco minutos depois do anterior.
export function groups(rows,now,days=7){
  const out=[];
  for(const r of rows.filter(r=>r.first>now-days*86400).sort((a,b)=>a.first-b.first||String(a.uid).localeCompare(String(b.uid)))){
    const last=out.at(-1);
    if(last&&r.first-last.at(-1).first<=WINDOW)last.push(r);else out.push([r]);
  }
  return out;
}

// Paragens das medições do próprio servidor. Só conta um intervalo vazio entre duas leituras.
export function gaps(points,step=300){
  const out=[];
  let start=null,seen=false;
  for(const p of points??[]){
    if(Number.isFinite(p.cpu)||Number.isFinite(p.ram)){
      if(start!==null&&p.time/1000-start>=2*step)out.push([start,p.time/1000]);
      start=null;seen=true;
    }else if(seen&&start===null)start=p.time/1000;
  }
  return out;
}

// O que costuma acontecer junto. Compara com a frequência habitual para não confundir rotina com relação.
export function patterns(episodes,min=3){
  const starts=Map.groupBy(episodes,e=>rule(e.rule)),out=[];
  const span=Math.max(86400,Math.max(...episodes.map(e=>e.first),0)-Math.min(...episodes.map(e=>e.first),Infinity));
  for(const [a,first] of starts)for(const [b,second] of starts){
    if(a===b)continue;
    const hits=first.filter(x=>second.some(y=>y.first>=x.first&&y.first-x.first<=WINDOW)).length;
    const expected=first.length*Math.min(1,second.length*WINDOW/span);
    if(hits>=min&&hits/first.length>=0.5&&hits>=3*expected)out.push({a,b,hits,total:first.length});
  }
  return out.sort((x,y)=>y.hits/y.total-x.hits/x.total||y.hits-x.hits).slice(0,10);
}

// A mesma falha vista por todas as fontes, por ordem. A primeira camada a dar sinal costuma ser a mais perto da origem.
const LAYERS=[[/^docker\./,'Docker'],[/^dns\./,'DNS'],[/^(access|cf)\./,'Rede'],[/^edge\./,'Aplicação'],[/^backup\./,'Cópias']];
export function sequence(group,{changes=[],boot=null,stops=[]}={}){
  const start=group[0].first,end=Math.max(...group.map(r=>r.resolved??r.first)),out=[],add=(at,layer,text)=>out.push({at:Math.floor(at),layer,text});
  for(const [from,to] of stops)if(from<=end&&to>=start-15*MINUTE){add(from,'Servidor','Deixou de haver medições do servidor');add(to,'Servidor','Voltaram as medições do servidor');}
  if(boot!==null&&boot>=start-15*MINUTE&&boot<=end)add(boot,'Servidor','O Debian arrancou');
  const near=new Map();
  for(const c of changes)if(c.at>=start-BEFORE&&c.at<=Math.max(end,start)+MINUTE)near.set(container(c.name)+'@'+Math.floor(c.at/60),c);
  for(const c of near.values())add(c.at,'Docker',container(c.name)+' mudou');
  for(const r of group){
    const layer=LAYERS.find(([p])=>p.test(r.id))?.[1]??'Outro';
    add(r.first,layer,r.title);
    if(r.resolved)add(r.resolved,layer,'Encerrado: '+r.title);
  }
  const order=out.sort((a,b)=>a.at-b.at).slice(0,30);
  return {steps:order,layers:[...new Set(order.map(s=>s.layer))],first:order[0]?.layer??null};
}

export function diagnose(group,{changes=[],boot=null,stops=[],learned=[]}={}){
  const start=group[0].first,ids=group.map(r=>r.id),has=p=>group.filter(r=>r.id.startsWith(p));
  const http=has('edge.http'),errors=has('edge.errors'),tunnel=has('cf.tunnel'),dns=has('dns.'),backup=has('backup.');
  const out=[];
  const add=(key,cause,rows,yes,no,steps,note=null)=>{
    yes=yes.filter(Boolean);no=no.filter(Boolean);
    if(!rows.length||!yes.length)return;
    out.push({key,cause,explains:rows.map(r=>r.title),covers:rows.map(r=>r.id),yes,no,steps,note,
      strength:no.length?'fraca':yes.length>1?'forte':'possivel'});
  };

  // 1. O próprio servidor parou.
  const stop=stops.find(([from,to])=>from<=start+MINUTE&&to>=start-15*MINUTE);
  const booted=boot!==null&&boot<=start+MINUTE&&boot>=start-15*MINUTE;
  const service=group.filter(r=>/^(edge|cf|dns|docker|access\.(lost|collector))/.test(r.id));
  if(stop||booted)add('server','O servidor parou ou reiniciou',service,
    [stop&&`Sem medições do servidor entre as ${clock(stop[0])} e as ${clock(stop[1])}.`,booted&&`O Debian arrancou às ${clock(boot)}, antes deste grupo.`,
      service.length>1&&'Mais do que um serviço foi afetado ao mesmo tempo.'],[],
    ['last -x -n 5 reboot shutdown','journalctl -b -1 -n 30 --no-pager','aegis doctor']);

  // 2. Uma alteração feita pouco antes.
  const near=changes.filter(c=>c.at<=start+2*MINUTE&&c.at>=start-BEFORE);
  const names=[...new Set(near.map(c=>container(c.name)))];
  if(names.length){
    const onlyAegis=names.length===1&&names[0]==='dashboard AEGIS';
    // O tráfego e os túneis dos sites não passam pelo dashboard: uma atualização dele não os explica.
    const affected=group.filter(r=>onlyAegis?/^docker\./.test(r.id):!/^(backup\.|edge\.peak|access\.(web|ssh|peer|devices))/.test(r.id));
    const named=affected.filter(r=>near.some(c=>r.id.endsWith('.'+c.name)));
    add('change',onlyAegis?'Atualização do dashboard AEGIS':'Alteração em containers',named.length?named:affected,
      [`${list(names.slice(0,4))}: alteração observada às ${clock(Math.min(...near.map(c=>c.at)))}.`,named.length>0&&'O aviso é sobre um dos containers alterados.'],
      [],
      ['aegis history','sudo docker ps -a --format "{{.Names}}\\t{{.Status}}"']);
  }

  // 3. O caminho até à Internet, partilhado pelos sites.
  if(tunnel.length)add('tunnel','Túnel Cloudflare em baixo',[...tunnel,...http],
    ['O Cloudflare indica um túnel degradado ou parado.',http.length>0&&`${http.length} de ${HOSTS} sites deixaram de responder no mesmo período.`],[],
    ['sudo docker ps --filter name=tunnel --format "{{.Names}}\\t{{.Status}}"','ping -c 3 1.1.1.1']);
  else if(http.length>1)add('path','Ligação à Internet ou túnel partilhado',http,
    [`${http.length} de ${HOSTS} sites falharam com menos de cinco minutos de intervalo.`,http.length===HOSTS&&'Nenhum site público ficou de fora.'],
    [http.length<HOSTS&&'Pelo menos um site continuou a responder.'],
    ['ping -c 3 1.1.1.1','ip route','sudo docker ps --format "{{.Names}}\\t{{.Status}}"']);

  // 4. Uma só aplicação.
  if(http.length===1&&!tunnel.length||!http.length&&errors.length){
    const rows=http.length?[...http,...errors.filter(e=>e.id.at(-1)===http[0].id.at(-1))]:errors;
    add('app',rows.length>1&&errors.length>1?'Falha em várias aplicações':'Falha na própria aplicação',rows,
      [http.length===1&&'Os outros sites e o túnel não abriram avisos.',errors.length>0&&'O Cloudflare registou respostas 5xx, ou seja, o pedido chegou ao servidor.'],[],
      ['sudo docker ps --format "{{.Names}}\\t{{.Status}}"','sudo docker logs --tail 50 NOME_DO_CONTAINER']);
  }

  const peak=has('edge.peak');
  if(peak.length)add('traffic',peak.length>1?'Mais tráfego em vários sites':'Mais tráfego no site',peak,
    ['Os pedidos ficaram acima da mediana das janelas anteriores. Podem ser visitas, robôs ou testes teus.'],[],[],
    http.length||errors.length?'Coincidiu com falhas: vê primeiro essas.':'Sem falhas no mesmo período. Vê os países e os eventos em Shield, Perimeter.');

  if(ids.includes('dns.disabled'))add('dns','Filtragem do Pi-hole em pausa',dns,
    ['O Pi-hole respondeu e indicou que a filtragem está desligada.'],[],['sudo docker exec pihole-pihole-1 pihole status']);
  if(backup.length)add('backup','Problema no backup da Chérie',backup,
    [ids.includes('backup.failed')?'O serviço terminou com erro.':'O relatório do backup não confirma uma cópia recente e completa.',ids.includes('backup.timer')&&'O temporizador está inativo.'],[],
    ['systemctl status cherie-backup.timer --no-pager','journalctl -u cherie-backup -n 30 --no-pager']);
  const access=group.filter(r=>['access.web','access.ssh'].includes(r.id));
  if(access.length)add('access','Tentativas de acesso falhadas',access,
    ['Pelo menos cinco falhas em dez minutos.',access.length>1&&'Aconteceu no dashboard e no SSH.'],[],
    ['sudo journalctl -u ssh --since "1 hour ago" --no-pager | grep -i failed']);
  if(ids.includes('edge.partial')||ids.includes('edge.unknown'))add('data','Dados incompletos dos sites',group.filter(r=>['edge.partial','edge.unknown'].includes(r.id)),
    ['O Cloudflare ou a recolha não devolveram todos os dados. Os sites podem estar bem.'],[],['systemctl status aegis-edge.service --no-pager','journalctl -u aegis-edge -n 20 --no-pager']);
  if(ids.includes('access.collector'))add('collector','Recolha da rede parada',has('access.collector'),['O coletor Nexus deixou de publicar dados.'],[],
    ['systemctl status aegis-nexus.timer aegis-nexus.service --no-pager']);

  const rank={forte:0,possivel:1,fraca:2};
  out.sort((x,y)=>rank[x.strength]-rank[y.strength]||y.covers.length-x.covers.length);
  const covered=new Set(out.flatMap(h=>h.strength==='fraca'?[]:h.covers));
  const present=new Set(ids.map(rule));
  return {sequence:sequence(group,{changes,boot,stops}),at:start,open:group.some(r=>r.state!=='resolved'),titles:group.map(r=>r.title),
    hypotheses:out.map(({covers,...h})=>h),unexplained:group.filter(r=>!covered.has(r.id)).map(r=>r.title),
    repeated:learned.filter(p=>present.has(p.a)&&present.has(p.b))};
}

export function diagnoses(rows,context,now){
  const all=groups(rows,now).map(g=>diagnose(g,context)).reverse();
  return [...all.filter(d=>d.open),...all.filter(d=>!d.open)].slice(0,8);
}

export const ruleNames={'dns.disabled':'Filtragem DNS desativada','cf.tunnel':'Túnel Cloudflare','docker.socket':'Socket Docker','docker.privileged':'Modo privilegiado',
  'access.web':'Falhas de entrada no dashboard','access.ssh':'Falhas de entrada por SSH','access.peer':'Novo dispositivo Tailscale','access.devices':'Equipamento novo na rede',
  'access.lost':'Equipamento sem responder','access.collector':'Recolha da rede parada',
  'edge.partial':'Dados parciais dos sites','edge.unknown':'Recolha dos sites indisponível','docker.unknown':'Inventário Docker indisponível','dns.unknown':'Leitura do Pi-hole indisponível'};
export function ruleName(id){
  const key=rule(id);
  if(ruleNames[key])return ruleNames[key];
  const m=/^edge\.(http|errors|peak)([0-2])$/.exec(key);
  if(m)return {http:'Sem resposta',errors:'Respostas 5xx',peak:'Pico de pedidos'}[m[1]]+' · site '+(Number(m[2])+1);
  return key.startsWith('backup.')?'Backup da Chérie':key;
}
