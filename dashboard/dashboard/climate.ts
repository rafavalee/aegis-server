export type Row={minuteUTC:number,t:number|null,h:number|null,lightPct:number,valid:number,total:number}
export type Metric='t'|'h'|'lightPct'
const clock=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Lisbon',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
export const local=(ts:number)=>clock.format(ts*1000)
export const stamp=(ts:number)=>local(ts).replace(/^(....)-(..)-(..) /,'$3/$2 · ')
export const dateBack=(day:string,n:number)=>new Date(Date.parse(day+'T00:00:00Z')-86400000*n).toISOString().slice(0,10)
export function mean(rows:Row[],key:Metric='t'){
 let sum=0,n=0
 for(const r of rows){const v=r[key],w=key==='lightPct'?r.total:r.valid;if(v!=null){sum+=v*w;n+=w}}
 return n?sum/n:null
}
export function trend(rows:Row[],now:number,key:Metric){
 const parts=[0,1].map(i=>rows.filter(r=>{const age=Math.floor(now/60)*60-r.minuteUTC;return age>i*900&&age<=(i+1)*900&&(key==='lightPct'||r.valid)}))
 const [a,b]=parts.map(p=>mean(p,key))
 return parts.every(p=>p.length>=10)&&a!=null&&b!=null?a-b:null
}
export function analyse(mins:Row[],week:Row[],now:number,c=[1,70,5,7,23,7,18,26,35,65]){
 const today=local(now).slice(0,10),yesterday=dateBack(today,1)
 const days=Array.from({length:7},(_,i)=>dateBack(today,6-i))
 const groups=new Map<string,Row[]>(),slots=new Map<string,Row[]>()
 let start=0,received=0,valid=0,ok=0
 for(const r of mins){
  if(r.minuteUTC+60>now||r.minuteUTC<now-86400)continue
  if(!start)start=r.minuteUTC
  received+=Math.min(2,r.total);valid+=Math.min(2,r.valid)
  if(r.t!=null&&r.h!=null&&r.t>=c[6]&&r.t<=c[7]&&r.h>=c[8]&&r.h<=c[9])ok+=Math.min(2,r.valid)
 }
 for(const r of week){
  if(!r.valid)continue
  const label=local(r.minuteUTC),hour=label.slice(0,13)
  if(!groups.has(hour))groups.set(hour,[])
  groups.get(hour)!.push(r)
  if(r.minuteUTC+900<=now){
   if(!slots.has(label))slots.set(label,[])
   slots.get(label)!.push(r)
  }
 }
 const pairs:number[]=[]
 for(const [label,a] of slots){
  const b=slots.get(yesterday+label.slice(10))
  if(label.startsWith(today)&&b)pairs.push(mean(a)!-mean(b)!)
 }
 const hours=days.flatMap(day=>Array.from({length:24},(_,i)=>{
  const key=day+' '+String(i).padStart(2,'0'),data=groups.get(key)??[]
  return {key,t:mean(data),n:data.reduce((a,r)=>a+r.valid,0)}
 }))
 const ranked=hours.filter(x=>x.t!=null&&x.n>=60&&x.key<local(now).slice(0,13)).sort((a,b)=>a.t!-b.t!)
 const from=String(c[4]).padStart(2,'0')+':00',to=String(c[5]).padStart(2,'0')+':00'
 const begin=local(now).slice(11)>=from?today:yesterday,end=c[4]>c[5]?dateBack(begin,-1):begin
 const night=week.filter(r=>{const l=local(r.minuteUTC);return r.valid&&l>=begin+' '+from&&l<end+' '+to})
 return {hours,ranked,night,days,received,valid,ok,start,expected:start?2*(Math.floor(now/60)-start/60):0,
 delta:pairs.length?pairs.reduce((a,b)=>a+b)/pairs.length:null,pairs:pairs.length}
}
export function csv(rows:Row[],step:number){
 return '\uFEFF'+['inicio_utc;lisboa;intervalo_s;temperatura_c;humidade_pct;luz_pct;validas;total',...rows.map(r=>[new Date(r.minuteUTC*1000).toISOString(),local(r.minuteUTC),step,r.t,r.h,r.lightPct,r.valid,r.total].map(v=>typeof v==='number'?String(v).replace('.',','):v).join(';'))].join('\r\n')
}
