// Pesquisa global: transforma o que o dashboard já mostra em resultados. Corre no browser, sem guardar nada.
const plain=s=>String(s??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const short=uid=>'INC-'+String(uid).slice(0,8).toUpperCase();

export function entries({inventory,shield,reports}){
  const out=[];
  for(const d of inventory?.devices??[])for(const x of [d,...(d.also??[])])
    out.push({view:'link',kind:'Equipamento',name:x.name??x.vendor??'Equipamento',detail:[...(x.ips??[]).filter(i=>!i.includes(':')),x.vendor].filter(Boolean).join(' · '),key:'d'+x.id});
  for(const c of shield?.docker?.current?.items??[])out.push({view:'pihole',kind:'Container',name:c.name,detail:'',key:'c'+c.name});
  for(const r of shield?.rows??[])out.push({view:'pihole',kind:'Incidente',name:r.title,detail:short(r.uid)+(r.state==='resolved'?' · encerrado':' · em aberto'),key:'i'+r.uid});
  for(const r of reports??[])out.push({view:'intel',kind:'Relatório',name:(r.kind==='diario'?'Diário':r.kind==='semanal'?'Semanal':'Mensal')+' de '+r.day,detail:'',key:'r'+r.kind+r.day});
  return out;
}
// Todas as palavras têm de aparecer. Primeiro os nomes que começam pelo que foi escrito.
export function find(list,query,max=12){
  const words=plain(query).split(/\s+/).filter(Boolean);
  if(words.join('').length<2)return [];
  const score=e=>plain(e.name).startsWith(words[0])?0:1;
  return list.filter(e=>{const t=plain([e.kind,e.name,e.detail].join(' '));return words.every(w=>t.includes(w));})
    .map((e,i)=>({e,i})).sort((a,b)=>score(a.e)-score(b.e)||a.i-b.i).slice(0,max).map(x=>x.e);
}
