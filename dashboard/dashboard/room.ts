import {local,mean,trend,analyse,type Row} from './climate.ts'
type Reading={t:number|null,h:number|null,ts:number}

const valid=(r:Row)=>r.valid>0&&r.h!=null&&r.t!=null
const median=(xs:number[])=>{
 const a=[...xs].sort((a,b)=>a-b)
 return (a[Math.floor(a.length/2)]+a[Math.floor((a.length-1)/2)])/2
}
export function pattern(week:Row[],now:number){
 const end=Math.floor(now/3600)*3600
 const hour=local(end-3600),ref=hour.slice(11,13),days=new Map<string,Row[]>()
 const closed=week.filter(r=>valid(r)&&r.minuteUTC+900<=end)
 const recent=closed.filter(r=>r.minuteUTC>=end-3600)
 for(const r of closed){
  const label=local(r.minuteUTC)
  if(label.slice(11,13)!==ref||label.slice(0,10)>=hour.slice(0,10))continue
  const key=label.slice(0,10)
  if(!days.has(key))days.set(key,[])
  days.get(key)!.push(r)
 }
 const full=(rs:Row[])=>rs.length>=3&&rs.reduce((n,r)=>n+r.valid,0)>=60
 const past=[...days.values()].filter(full)
 const diff=(k:'t'|'h')=>full(recent)&&past.length>=3?mean(recent,k)!-median(past.map(p=>mean(p,k)!)):null
 return {ref,n:past.length,t:diff('t'),h:diff('h')}
}
export function report(rows:Row[],week:Row[],now:number,a?:Reading|null,c=[1,70,5,7,23,7,18,26,35,65]){
 const inBand=(t:number,h:number)=>t>=c[6]&&t<=c[7]&&h>=c[8]&&h<=c[9]
 const minutes=rows.filter(r=>valid(r)&&r.minuteUTC>=now-now%60-3600&&r.minuteUTC+60<=now)
 const n=minutes.length
 const score=n>=15?Math.round(100*minutes.filter(r=>inBand(r.t!,r.h!)).length/n):null
 const night=analyse([],week,now,c).night.filter(r=>r.minuteUTC+900<=now&&r.valid>=15)
 const comfortable=night.filter(r=>inBand(r.t!,r.h!)).length
 const sleep={n:night.length,h:mean(night,'h'),pct:night.length>=4?Math.round(100*comfortable/night.length):null}
 const base={n,score,sleep,normal:pattern(week,now)}
 if(!a||now-a.ts>=180||now-a.ts< -15||a.h==null||a.t==null||!(a.h>0&&a.h<=100&&a.t>=0&&a.t<=50))return {...base,live:null}
 const {t,h}=a
 const alpha=Math.log(h/100)+17.62*t/(243.12+t)
 const dew=243.12*alpha/(17.62-alpha),gap=t-dew
 const dt=trend(rows,now,'t'),dh=trend(rows,now,'h')
 const sharpT=dt!=null&&Math.abs(dt)>=2,sharpH=dh!=null&&Math.abs(dh)>=10
 const advice=[]
 if(gap<=3)advice.push('Verifica se há gotas nos vidros ou nas superfícies mais frias.')
 if(h>c[9])advice.push('Humidade alta. Se o ar exterior tiver um ponto de orvalho inferior, experimenta ventilar.')
 if(h<c[8])advice.push('Humidade baixa. Confirma a medição longe de fontes de calor.')
 if(t>c[7])advice.push('O quarto está quente. Reduz a exposição solar ou ventila se estiver mais fresco lá fora.')
 if(t<c[6])advice.push('Temperatura baixa. Verifica se há correntes de ar junto do sensor.')
 if(sharpT||sharpH)advice.push('Mudança rápida. Verifica se abriste uma janela ou deslocaste o sensor.')
 if(!advice.length)advice.push('Temperatura e humidade dentro da faixa definida. Sem ajustes sugeridos.')
 return {...base,live:{comfortable:inBand(t,h),dew,gap,dt,dh,sharpT,sharpH,advice}}
}
