import {report} from './room'
import type {Row} from './climate'
import './brief.css'
const fmt=(x:number|null,u:string,sign=false)=>x==null?'—':(sign&&x>=.05?'+':'')+(Math.abs(x)<.05?0:x).toFixed(1).replace('.',',')+u
export default function RoomBrief({rows,week,now,reading,c}:{c:number[],rows:Row[],week:Row[],now:number,reading?:{ts:number,t:number|null,h:number|null}|null}){
 const {live,score,n,normal,sleep}=report(rows,week,now,reading,c)
 return <><article className="brief">
 <div className="br-score"><svg viewBox="0 0 100 100" aria-hidden="true">
 <circle cx="50" cy="50" r="44" stroke="var(--rule)"/>
 <circle cx="50" cy="50" r="44" transform="rotate(-90 50 50)" stroke="var(--green)" pathLength="100" strokeDasharray={String(score??0)+' 100'}/>
 </svg><div>{score??'—'}<small>/ 100</small></div></div>
 <div><small>CONFORTO　/　ÚLTIMA HORA</small><h2>{!live?'Leitura indisponível':live.sharpT||live.sharpH?'Mudança rápida':live.gap<=3?'Perto da saturação':live.comfortable?'Dentro da faixa':'Fora da faixa'}</h2>
 {live?.advice.map(t=><p key={t}>{t}</p>)}<small>{n} de 60 minutos válidos{score==null?' · mínimo de 15 para calcular o índice':''}</small></div>
 <div className="br-dew"><small>CONDENSAÇÃO</small><strong>{live?fmt(live.dew,' °C'):'—'}</strong>
 {live&&<small>Possível em superfícies a esta temperatura ou mais frias. Margem do ar {fmt(live.gap,' °C')}.</small>}</div>
 </article>
 <div className="br-strip">
 <div><small>Variação · 15 min</small><b>{live&&(live.dt!=null||live.dh!=null)?fmt(live.dt,' °C',true)+' / '+fmt(live.dh,' pp',true):'A recolher dados'}</b></div>
 <div><small>Habitual · {normal.ref}h · {normal.n} dias</small><b>{normal.n<3?'Mínimo de 3 dias':normal.t==null?'Hora incompleta':fmt(normal.t,' °C',true)+' / '+fmt(normal.h,' pp',true)}</b></div>
 <div><small>Noite · {c[4]}h–{c[5]}h</small><b>{sleep.pct==null?'A aguardar 4 intervalos':sleep.pct+' % na faixa · '+fmt(sleep.h,' % HR')}</b><small>{sleep.n*15} min observados</small></div>
 </div>
 <details><summary>Como interpretar esta análise?</summary>
 <p>O índice é a percentagem de minutos válidos na faixa de {c[6]}–{c[7]} °C e {c[8]}–{c[9]} % HR na última hora. Usa médias por minuto. O título avalia a leitura atual. A temperatura real das superfícies é desconhecida. Destacamos uma margem de até 3 °C para o ponto de orvalho.</p>
 <p>Mudança rápida a partir de 2 °C ou 10 pontos percentuais de humidade entre dois blocos consecutivos de 15 minutos. O habitual compara a última hora fechada com a mediana dessa hora em pelo menos três dias anteriores da janela de sete dias. Cada hora requer três quartos de hora e 60 leituras válidas.</p>
 <p>O resumo noturno usa intervalos completos de 15 minutos com pelo menos 15 leituras válidas. A percentagem refere-se aos intervalos observados. Não mede o sono.</p></details></>
}
