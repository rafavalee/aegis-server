// V14.7 e V14.8 · Leitura do inventário: tipo provável, confiança, duplicados e rotina. Só sugere, nunca decide.
const DAY=86400;
export const TYPES={telemovel:'Telemóvel ou tablet',computador:'Computador',tv:'Televisão',consola:'Consola',casa:'Casa inteligente',impressora:'Impressora',rede:'Equipamento de rede',servidor:'Servidor',outro:'Outro'};
const plain=s=>String(s??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const HINTS=[
  ['tv',/\b(tv|televis\w*|bravia|chromecast|firetv|fire-tv|roku|webos|apple-?tv|smart-?tv)\b|\btv-|-tv\b/],
  ['consola',/\b(playstation|ps[345]|xbox|nintendo|switch|consola)\b/],
  ['impressora',/\b(impressora|printer|laserjet|deskjet|officejet|epson|brother)\b/],
  ['telemovel',/\b(iphone|ipad|android|galaxy|pixel|redmi|oneplus|telemovel|telefone|tablet|phone|xiaomi|oppo|realme|huawei|honor)\b/],
  ['computador',/\b(pc|laptop|portatil|desktop|macbook|imac|notebook|computador|thinkpad|surface)\b|desktop-|laptop-/],
  ['casa',/\b(espressif|esp32|esp8266|tuya|shelly|sonoff|tapo|kasa|hue|alexa|echo|google-?home|nest|lampada|tomada|camara)\b/],
  ['rede',/\b(router|repetidor|extender|access-?point|switch-?\d+p|mesh)\b/],
];
// O nome manda mais do que o fabricante: uma marca vende televisões e telemóveis.
export function guessType(d){
  if(d.role==='router')return 'rede';
  if(d.role==='servidor')return 'servidor';
  if(d.kind==='sensor')return 'casa';
  for(const source of [d.name,d.autoName,d.vendor]){
    const t=plain(source);
    if(t)for(const [type,hint] of HINTS)if(hint.test(t))return type;
  }
  return null;
}

// Quanto se pode confiar em que este equipamento é quem parece ser. Não mede se é seguro.
export function confidence(d){
  const yes=[],no=[];
  if(d.revision>0&&d.trust!=='unknown')yes.push('Classificado por ti');
  if(d.role)yes.push('Papel conhecido na rede');
  if(d.name)yes.push('Tem nome');else no.push('Sem nome');
  if(d.vendor)yes.push('Fabricante conhecido');
  if(d.private&&!d.also.length)no.push('Endereço aleatório: pode mudar de identidade');
  if(d.seen===null)no.push('Nunca observado');
  if(d.kind==='fisico'&&d.seen!==null&&d.samples<60)no.push('Menos de uma hora de observação');
  const points=yes.length-no.length+(d.revision>0&&d.trust!=='unknown'||d.role?1:0);
  return {level:points>=3?'alta':points>=1?'media':'baixa',yes,no};
}

const generic=new Set(['','android','iphone','ipad','unknown','localhost','dispositivo','equipamento','espressif','samsung','apple','galaxy']);
// "Galaxy-S21 · CDEF" e "galaxy-s21.home" são o mesmo nome.
const key=name=>plain(name).replace(/ · [0-9a-f]{4}$/,'').replace(/\.(home|lan|local|localdomain)$/,'').replace(/[^a-z0-9]+/g,'');
const present=d=>['confirmada','estimada'].includes(d.state);
export function duplicates(devices){
  const out=[],used=new Set();
  const home=devices.filter(d=>d.kind==='fisico'&&!d.role),names=Map.groupBy(home,d=>key(d.autoName??d.name));
  for(const [name,list] of names){
    if(generic.has(name)||name.length<4||list.length<2)continue;
    const sorted=[...list].sort((a,b)=>a.first-b.first),to=sorted[0];
    for(const from of sorted.slice(1)){
      // Dois ligados ao mesmo tempo com o mesmo nome são dois equipamentos, ou o mesmo por cabo e Wi-Fi: não dá para saber.
      if(present(from)&&present(to)||!(from.private||to.private)||used.has(from.id))continue;
      used.add(from.id);
      out.push({from:from.id,to:to.id,why:'Mesmo nome e endereço aleatório. Neste momento não estão os dois ligados.'});
    }
  }
  for(const d of devices.filter(d=>d.kind==='tailnet')){
    const name=key(d.name),match=generic.has(name)?[]:names.get(name)??[];
    if(match.length===1)out.push({from:d.id,to:match[0].id,why:'O nome no Tailscale é igual ao nome na rede de casa.'});
  }
  return out;
}

const zone=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Lisbon',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'});
export function localHour(hour){
  const p=Object.fromEntries(zone.formatToParts(new Date(hour*3600000)).map(x=>[x.type,x.value]));
  return {day:p.year+'-'+p.month+'-'+p.day,hour:Number(p.hour)};
}
// Rotina a partir das horas guardadas. Só existe nos equipamentos com registo ligado.
export function routine(hours,now,on){
  if(!hours?.length)return null;
  const days=new Map(),byHour=Array.from({length:24},()=>[]),today=Math.floor(now/3600);
  for(const [h,share] of hours){
    const l=localHour(h),d=days.get(l.day)??{day:l.day,sum:0,n:0};
    d.sum+=share;d.n++;days.set(l.day,d);
    if(h<today-1)byHour[l.hour].push(share>=0.5?1:0);
  }
  const usual=byHour.map(v=>v.length?v.reduce((a,b)=>a+b,0)/v.length:null),depth=Math.min(...byHour.map(v=>v.length));
  const current=localHour(today).hour,seen=byHour[current].length,rate=usual[current];
  let unusual=null;
  // Duas semanas de dados para esta hora. Antes disso, tudo parece invulgar.
  if(seen>=14&&on===true&&rate<=0.1)unusual='Está ligado a uma hora em que quase nunca está.';
  if(seen>=14&&on===false&&rate>=0.9)unusual='Costuma estar ligado a esta hora e não está.';
  return {week:[...days.values()].slice(-7).map(d=>({day:d.day,share:d.sum/d.n,hours:d.n})),usual,days:days.size,ready:depth>=7,unusual};
}
