// Lista os grupos de incidentes, o que o diagnóstico propõe e, com ENSAIOS, compara com as causas provocadas.
// Só leitura: abre as bases em modo readOnly.
import {DatabaseSync} from 'node:sqlite';
const app=process.env.AEGIS_APP??'/app/dashboard/',history=process.env.AEGIS_HISTORY??'/history/';
const {diagnose,gaps,groups,patterns,ruleName}=await import('file://'+app+'diagnose.mjs');
const open=name=>new DatabaseSync(history+name,{readOnly:true});
const db=open('shield.sqlite'),host=open('host.sqlite'),now=Math.floor(Date.now()/1000);
const rows=db.prepare('SELECT uid,rule AS id,first,resolved FROM iq_episode ORDER BY first').all()
  .map(r=>({...r,title:ruleName(r.id),state:r.resolved===null?'active':'resolved'}));
const changes=db.prepare('SELECT at,name FROM iq_change ORDER BY at').all();
const seen=new Map(host.prepare('SELECT ts/300000 AS slot,avg(cpu) AS cpu FROM host_samples GROUP BY slot').all().map(r=>[r.slot,r.cpu??0]));
const slots=[...seen.keys()],first=Math.min(...slots),last=Math.max(...slots);
const points=slots.length?Array.from({length:last-first+1},(_,i)=>({time:(first+i)*300000,cpu:seen.get(first+i)??null})):[];
const context={changes,stops:gaps(points),learned:patterns(rows.map(r=>({rule:r.id,first:r.first})))};
const time=t=>new Date(t*1000).toLocaleString('pt-PT',{timeZone:'Europe/Lisbon',dateStyle:'short',timeStyle:'short'});
console.log('AEGIS · '+rows.length+' incidentes · alterações registadas desde '+(changes.length?time(changes[0].at):'—')+' · paragens do servidor: '+(context.stops.map(([a,b])=>time(a)+' a '+time(b)).join('; ')||'nenhuma'));
groups(rows,now).forEach((g,i)=>{
  const d=diagnose(g,context),end=Math.max(...g.map(r=>r.resolved??now));
  console.log(`${String(i+1).padStart(2)} | ${time(d.at)} | ${Math.max(1,Math.round((end-d.at)/60))} min | ${d.titles.join(' + ')} | ${d.hypotheses.map(h=>h.cause+' ('+h.strength+')').join(' ; ')||'sem causa'}`);
});

// Critério fixado antes do ensaio. Cada causa provocada aceita só estas propostas.
const accepted={filtro:[['dns']],rede:[['collector']],site:[['app','change']],sobreposto:[['app','change'],['dns']]};
const trials=(process.env.ENSAIOS??'').trim().split('\n').filter(Boolean).map(l=>l.split('\t')).map(([name,from,to])=>({name,from:Number(from),to:Number(to)}));
if(trials.length){
  const total={certo:0,parcial:0,errado:0,'sem causa':0,'não detetado':0};
  let extra=0;
  console.log('\nEnsaio | detetado após | resultado | propostas');
  for(const t of trials){
    const found=groups(rows,now).filter(g=>g[0].first>=t.from-30&&g[0].first<=t.to+300);
    const proposals=found.flatMap(g=>diagnose(g,context).hypotheses.filter(h=>h.strength!=='fraca'));
    const wanted=accepted[t.name],keys=proposals.map(h=>h.key),hit=wanted.filter(w=>w.some(k=>keys.includes(k))).length;
    const wrong=proposals.filter(h=>!wanted.flat().includes(h.key));
    const result=!found.length?'não detetado':!proposals.length?'sem causa':hit===wanted.length?'certo':hit?'parcial':'errado';
    total[result]++;extra+=wrong.length;
    console.log([t.name,found.length?Math.round((found[0][0].first-t.from)/60)+' min':'—',result,proposals.map(h=>h.cause+(wrong.includes(h)?' [a mais]':'')).join(' ; ')||'—'].join(' | '));
  }
  console.log('\nEnsaios: '+trials.length+' · '+Object.entries(total).map(([k,v])=>k+' '+v).join(' · ')+' · propostas a mais: '+extra);
}
