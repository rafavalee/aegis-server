// V16 · Que dispositivos têm a sessão aberta. Só em memória: acaba tudo quando o dashboard reinicia.
const BROWSERS=[['Edge',/Edg(?:e|A|iOS)?\//],['Firefox',/(?:Firefox|FxiOS)\//],['Opera',/OPR\//],['Chrome',/(?:Chrome|CriOS)\//],['Safari',/Safari\//]];
const SYSTEMS=[['Android',/Android/],['iPhone',/iPhone/],['iPad',/iPad/],['Windows',/Windows/],['macOS',/Mac OS X/],['Linux',/Linux/]];
// Nunca guarda o texto completo, que o próprio browser pode falsificar. É uma pista, não uma prova.
export function device(agent){
  const text=typeof agent==='string'?agent.slice(0,400):'',name=list=>list.find(([,r])=>r.test(text))?.[0];
  return [name(BROWSERS),name(SYSTEMS)].filter(Boolean).join(' em ')||'Desconhecido';
}
export const list=(sessions,current,now)=>[...sessions].filter(([,s])=>s.expires>now)
  .map(([id,s])=>({current:id===current,account:s.name,device:s.device,start:s.start,seen:s.seen,expires:s.expires})).sort((a,b)=>Number(b.current)-Number(a.current)||b.seen-a.seen);
