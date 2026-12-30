import {useDevice,Device,defaults} from './Device'
import Diagnostics from './Diagnostics';
import RoomBrief from './RoomBrief'
import {useEffect,useState} from 'react'
import {analyse,csv,mean,stamp,trend,type Metric,type Row} from './climate'
import './atmosphere.css'
const names={t:'Temperatura',h:'Humidade',lightPct:'Luz relativa'}
const labels={online:'Online',offline:'Sem sinal',sensor_error:'Falha no DHT11',waiting:'A aguardar',collector_offline:'MQTT desligado'}
type Data={now:number,interval:number,rows:Row[],status:{state:keyof typeof labels,ageSeconds:number|null,latest:null|{t:number|null,h:number|null,adc:number,ts:number,rssi:number,uptime:number}}}
const f=(v:number|null|undefined,u='')=>v==null?'—':v.toFixed(1).replace('.',',')+u
const signed=(v:number|null,u=' °C')=>v==null?'—':Math.abs(v)<.05?f(0,u):(v>0?'+':'')+f(v,u)
const duration=(s:number)=>s<60?s+' s':(s>=3600?Math.floor(s/3600)+' h ':'')+Math.floor(s%3600/60)+' min'
const unit=(k:Metric)=>k==='t'?' °C':' %'
function download(d:Data,p:string){
 const a=document.createElement('a')
 a.href=URL.createObjectURL(new Blob([csv(d.rows,d.interval)],{type:'text/csv;charset=utf-8'}))
 a.download='Atmosphere-'+p+'-'+d.now+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000)
}
function Plot({rows,k,step,mini=false}:{rows:Row[],k:Metric,step:number,mini?:boolean}){
 const [focus,pick]=useState<number|null>(null)
 const points=rows.filter(r=>r[k]!=null)
 if(!points.length)return <p className="quiet">Sem medições neste período.</p>
 const vals=points.map(r=>r[k]!),lo=Math.min(...vals),hi=Math.max(...vals),mid=(hi+lo)/2
 const pad=Math.max(k==='t' ? 0.5 : 1,(hi-lo)*.62),first=points[0].minuteUTC,last=points.at(-1)!.minuteUTC
 const x=(r:Row)=>6+988*(r.minuteUTC-first)/Math.max(step,last-first)
 const y=(r:Row)=>110-100*(r[k]!-mid)/pad
 const chunks:Row[][]=[]
 points.forEach((r,i)=>{if(!i||r.minuteUTC-points[i-1].minuteUTC!==step)chunks.push([]);chunks.at(-1)!.push(r)})
 const idx=Math.min(focus??points.length-1,points.length-1),pt=points[idx],u=unit(k)
 return <div className={mini?'cl-plot mini':'cl-plot'}>
 {!mini&&<div className="cl-flex"><b>{stamp(pt.minuteUTC)} · {f(pt[k],u)}</b><small>{k==='lightPct'?pt.total:pt.valid} amostras</small></div>}
 <div className="cl-canvas">
 {!mini&&<aside>{[mid+pad,mid,mid-pad].map(v=><small key={v}>{f(v)}</small>)}</aside>}
 <svg role="img" aria-label={names[k]+' · '+f(lo,u)+' a '+f(hi,u)} viewBox="0 0 1000 220" preserveAspectRatio="none" onPointerLeave={()=>pick(null)} onPointerMove={e=>{
 const rect=e.currentTarget.getBoundingClientRect(),at=(e.clientX-rect.left)*1000/rect.width
 pick(points.reduce((a,r,i)=>Math.abs(x(r)-at)<Math.abs(x(points[a])-at)?i:a,0))
 }}>
 <defs><linearGradient id={mini?'moon':'daylight'} x2="0" y2="1"><stop stopColor="currentColor" stopOpacity=".32"/><stop offset="1" stopColor="currentColor" stopOpacity="0"/></linearGradient></defs>
 {[10,60,110,160,210].map(v=><path key={v} d={'M0 '+v+'H1000'} stroke="var(--rule)" vectorEffect="non-scaling-stroke"/>)}
 {chunks.map(c=>{const line='M'+c.map(r=>x(r)+' '+y(r)).join('L')
 return <g key={c[0].minuteUTC}><path d={line+'V220H'+x(c[0])+'Z'} fill={mini?'url(#moon)':'url(#daylight)'}/>
 <path d={line} stroke="currentColor" strokeWidth="2" fill="none" vectorEffect="non-scaling-stroke"/>
 {c.length===1&&<circle cx={x(c[0])} cy={y(c[0])} r="4" fill="currentColor"/>}</g>})}
 <path d={'M'+x(pt)+' 0v220'} stroke="currentColor" strokeDasharray="4 4"/>
 <circle cx={x(pt)} cy={y(pt)} r={mini?9:5} fill="currentColor" stroke="var(--paper)" strokeWidth="2"/>
 </svg></div>
 <div className="cl-flex"><small>{stamp(first)}</small><small>{mini?stamp(pt.minuteUTC)+' · '+f(pt.t,u):stamp(last)}</small></div>
 {!mini&&<><input aria-label="Explorar histórico" type="range" min="0" max={points.length-1} value={idx} onChange={e=>pick(+e.target.value)}/>
 <div className="cl-summary">{[['Mínima',lo],['Média',mean(points,k)],['Máxima',hi]].map(([l,v])=><div key={l}><small>{l}</small><strong>{f(v as number,u)}</strong></div>)}</div></>}
 </div>
}
function Insights({day,week,c}:{c:number[],day:Data,week:Data}){
 const {days,hours,ranked,night,delta,pairs,received,expected,valid,ok,start}=analyse(day.rows,week.rows,day.now,c)
 const [hover,show]=useState<number|null>(null)
 const cell=hover==null?null:hours[hover]
 const pct=expected?100*received/expected:null
 const good=valid?100*ok/valid:null
 const range=night.length>=2?night.at(-1)!.t!-night[0].t!:null
 const short=(s:string)=>s.slice(8,10)+'/'+s.slice(5,7)
 return <>
 <div className="cl-cards">
 <article><small>Hoje vs. ontem</small><strong>{signed(delta)}</strong><span>{pairs?pairs+' intervalos comuns de 15 min':'A aguardar horários comuns'}</span></article>
 <article><small>Conforto · 24 h</small><strong>{valid?'≈ '+duration(ok*30):'—'}</strong><span>{valid?f(good,' %')+' do tempo medido':'A aguardar minutos válidos'}</span></article>
 <article><small>Disponibilidade · 24 h</small><strong>{f(pct,' %')}</strong><span>{expected?received+' de '+expected+' esperadas':'A aguardar o primeiro minuto'}</span></article>
 </div>
 <article><div className="cl-flex"><h2>Ritmo semanal</h2><small>Temperatura média · Lisboa</small></div>
 <div className="cl-scroll"><div className="cl-grid" onKeyDown={e=>{
  // Um só ponto de paragem com o Tab. As setas percorrem as horas e os dias.
  const by={ArrowRight:1,ArrowLeft:-1,ArrowDown:24,ArrowUp:-24}[e.key],to=(hover??0)+(by??0);
  if(!by||to<0||to>=hours.length)return;
  e.preventDefault();e.currentTarget.querySelector<HTMLElement>('[data-h="'+to+'"]')?.focus();}}>
 <span/>{Array.from({length:24},(_,i)=><small key={i}>{i%3===0?i+'h':''}</small>)}
 {days.map((d,i)=><div className="cl-day" key={d}><small>{short(d)}</small>
 {hours.slice(i*24,i*24+24).map((r,j)=><button key={j} data-h={i*24+j} tabIndex={i*24+j===(hover??0)?0:-1} aria-label={r.key+'h '+f(r.t,' °C')} onFocus={()=>show(i*24+j)} onMouseEnter={()=>show(i*24+j)} onClick={()=>show(i*24+j)}>
 <svg viewBox="0 0 24 24" preserveAspectRatio="none"><rect width="24" height="24" rx="4" fill={r.t==null?'var(--raised)':r.t<18?'#749eeb':r.t<21?'#72c2bb':r.t<24?'#b4a4dc':r.t<=26?'#e7b878':'#e68484'}/></svg></button>)}</div>)}
 </div></div>
 <div className="cl-flex"><small>{cell?short(cell.key)+' · '+cell.key.slice(-2)+'h · '+(cell.n?f(cell.t,' °C')+' · '+cell.n+' leituras':'Sem dados'):'Seleciona uma hora'}</small>
 <small className="cl-key">Sem dados <i/>&lt;18 <i/>18–21 <i/>21–24 <i/>24–26 <i/>&gt;26 °C</small></div>
 <div className="cl-ext">{['Hora mais fria','Hora mais quente'].map((l,i)=>{const v=i?ranked.at(-1):ranked[0];return <div key={l}><small>{l}</small><strong>{f(v?.t,' °C')}</strong>{v?short(v.key)+' · '+v.key.slice(-2)+'h':'A aguardar 60 leituras numa hora fechada'}</div>})}</div>
 </article>
 <div className="cl-bottom"><article><div className="cl-flex"><h2>Noite</h2><small>{c[4]}h – {c[5]}h</small></div>
 {night.length?<><strong>{f(mean(night),' °C')}</strong><small> Média · variação {signed(range)}</small>
 <Plot rows={night} k="t" step={900} mini/></>:<p className="quiet">O gráfico aparece com as primeiras leituras da noite.</p>}</article>
 <article><h2>Qualidade dos dados</h2>
 <p>Receção <b>{f(pct,' %')}</b></p><progress max="100" value={pct??0}/>
 <p>DHT11 válido <b>{f(received?100*valid/received:null,' %')}</b></p><progress max="100" value={received?100*valid/received:0}/>
 <small>{start?'Desde '+stamp(start)+' · uma leitura a cada 30 s':'A aguardar dados'}</small></article></div>
 <details><summary>Como são calculadas as métricas?</summary>
 <p>Histórico e CSV usam médias por intervalo. Os extremos são dessas médias. As linhas interrompem-se onde faltam intervalos. A média geral é ponderada pelas leituras.</p>
 <p>Receção estimada nos minutos fechados das últimas 24 h desde o primeiro minuto com dados, até duas amostras por minuto. Falhas anteriores ficam fora da conta. O conforto usa a média de cada minuto válido e 30 s por amostra válida, entre {c[6]} e {c[7]} °C e {c[8]} e {c[9]} % HR.</p>
 <p>Setas comparam os últimos 15 min completos com os 15 anteriores, com pelo menos dez minutos de dados em cada bloco. Hoje e ontem usam a diferença média dos quartos de hora fechados comuns.</p>
 <p>Mapa dos últimos sete dias de calendário. Horas com pelo menos 60 leituras válidas e já terminadas contam para os extremos. A noite mais recente usa médias de 15 min, incluindo períodos parciais. Variação entre primeira e última média disponível.</p></details>
 </>
}
export default function Atmosphere(){
 const device=useDevice(),c=device.s?.applied??defaults
 const [period,choose]=useState('24h'),[metric,set]=useState<Metric>('t')
 const [all,save]=useState<Record<string,Data>>({}),[error,fail]=useState(false)
 useEffect(()=>{
 let done=false,id=0
 const c=new AbortController()
 async function load(){
 try{
 const parts=await Promise.all([...new Set(['24h','7d',period])].map(async p=>{
 const r=await fetch('/api/atmosphere/'+p,{signal:c.signal,cache:'no-store'})
 if(!r.ok)throw Error()
 return [p,await r.json()]
 }))
 if(!done){save(Object.fromEntries(parts));fail(false)}
 }catch{if(!done){save({});fail(true)}}
 if(!done)id=window.setTimeout(load,30000)
 }
 load();return ()=>{done=true;c.abort();clearTimeout(id)}
 },[period])
 const day=all['24h'],week=all['7d'],d=all[period],s=day?.status,a=s?.latest
 const fresh=s?.state==='online',t=fresh?a?.t:null,h=fresh?a?.h:null
 return <section className="climate" data-key={metric}>
 <div className="cl-flex"><div><small>QUARTO　/　ESP32</small><h1>Atmosphere</h1></div>
 <div className="cl-device"><b role="status" data-on={fresh}>● {error?'Coletor indisponível':s?labels[s.state]:'A atualizar…'}</b>
 {a&&<small>{stamp(a.ts)} · {a.rssi} dBm · Ativo há {duration(a.uptime)}</small>}</div></div>
 {error&&<p>Nova tentativa dentro de 30 segundos.</p>}
 {day&&week&&<>
 <Diagnostics status={s} rows={day.rows} now={day.now}/>
 <div className="cl-cards">{(Object.keys(names) as Metric[]).map((k,i)=>{
 const change=trend(day.rows,day.now,k)
 const v=k==='t'?t:k==='h'?h:a&&(fresh||s.state==='sensor_error')?a.adc*100/4095:null
 return <button key={k} aria-pressed={metric===k} onClick={()=>set(k)}>
 <small>{names[k]}</small><strong>{f(v,unit(k))}</strong>
 <span>{v==null?'Sem sinal atual':change==null?'A recolher tendência':Math.abs(change)<.05?'→ Estável':(change>0?'↗︎ ':'↘︎ ')+signed(change,i?' pp':' °C')+' / 15 min'}</span>
 </button>})}</div>
 <Device {...device}/>
 <RoomBrief c={c} rows={day.rows} week={week.rows} now={day.now} reading={fresh?a:null}/>
 <article><div className="cl-flex"><h2>{names[metric]}</h2><div className="cl-tabs">{['24h','7d','90d'].map(p=><button key={p} aria-pressed={period===p} onClick={()=>choose(p)}>{p}</button>)}
 <button disabled={!d?.rows.length} onClick={()=>download(d,period)}>↓ CSV</button></div></div>
 {d?<><small>Médias de {d.interval===60?'1 minuto':d.interval===900?'15 minutos':'1 dia UTC'} · {d.rows.reduce((a,r)=>a+(metric==='lightPct'?r.total:r.valid),0)} leituras</small>
 <Plot key={metric+period} rows={d.rows} k={metric} step={d.interval}/></>:<p>A atualizar…</p>}</article>
 <Insights c={c} day={day} week={week}/>
 </>}
 </section>
}
