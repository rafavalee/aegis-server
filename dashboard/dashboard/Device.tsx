import {useState,useEffect} from 'react'
export const defaults=[1,70,5,7,23,7,18,26,35,65,0,0,0,4095]
// Mantém a leitura dentro dos limites que o coletor e o firmware aceitam.
export const calibrate=(i:number,raw:number)=>i===12?Math.min(3995,Math.max(0,raw)):Math.min(4095,Math.max(100,raw))
type State={values:number[],version:number,applied:number[],confirmed:boolean,enabled:boolean,display:number|null,raw:number|null,firmware:string|null,connected:boolean}
export function useDevice(){
 const [s,update]=useState<State>()
 useEffect(()=>{
 let done=false
 async function poll(){try{
 const r=await fetch('/api/room-device',{cache:'no-store',signal:AbortSignal.timeout(6000)})
 if(!r.ok)throw Error()
 const v=await r.json()
 if(!done)update(old=>old&&old.version>v.version?old:v)
 }catch{if(!done)update(undefined)}}
 poll();const id=setInterval(poll,8000);return ()=>{done=true;clearInterval(id)}
 },[])
 return {s,update}
}
export function Device({s,update}:ReturnType<typeof useDevice>){
 const [edit,set]=useState<{v:number[],version:number}>(),[note,say]=useState(''),[busy,wait]=useState(false)
 if(!s)return <small>Controlo indisponível · a tentar novamente</small>
 const v=edit?.v??s.values
 function change(i:number,n:number){
 const a=v.slice();a[i]=n;set({v:a,version:edit?.version??s!.version});say('')
 }
 const num=(i:number,l:string,min:number,max:number,scale=1)=><label>{l}<input required type="number" step={1/scale} min={min} max={max} value={Number.isFinite(v[i])?v[i]/scale:''} onChange={e=>change(i,Math.round(e.target.valueAsNumber*scale))}/></label>
 const hours=(i:number,l:string)=><label>{l}<select value={v[i]} onChange={e=>change(i,+e.target.value)}>{Array.from({length:24},(_,j)=><option key={j} value={j}>{String(j).padStart(2,'0')}:00</option>)}</select></label>
 async function submit(){
 if(!edit||busy||!s?.enabled)return
 if(!v[3]||v[4]===v[5]||v[6]>=v[7]||v[8]>=v[9]||v[13]-v[12]<100)return say('Escolhe pelo menos uma página, horas distintas e limites crescentes. O ADC precisa de 100 pontos de diferença.')
 wait(true);say('')
 try{
 const r=await fetch('/api/room-device',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({version:edit.version,values:v}),signal:AbortSignal.timeout(8000)})
 if(!r.ok){say(r.status===409?'Configuração alterada noutra sessão. Cancela e volta a editar.':'Pedido recusado. Confirma os limites e a sessão.');return}
 update(await r.json());set(undefined)
 }catch{say('Sem confirmação do servidor. Verifica o estado antes de repetir.')}finally{wait(false)}
 }
 return <details className="device138"><summary>Controlo do ESP32　·　{s.confirmed?'Confirmado':!s.firmware?'A aguardar firmware':!s.connected?'Sem sinal':'A aguardar confirmação'}　·　OLED {s.display===1?'ligado':s.display===0?'desligado':'—'}</summary>
 <p>Firmware {s.firmware??'por confirmar'} · ADC bruto {s.raw??'—'} · Revisão {s.version} · {s.connected?'Ligado':'Sem confirmação recente'}</p>
 {!s.enabled&&<p>Preview · podes experimentar os campos. Só a produção envia alterações.</p>}
 <form onSubmit={e=>{e.preventDefault();submit()}}><fieldset disabled={busy}>
 <legend>Ecrã</legend>
 <label>Modo<select value={v[0]} onChange={e=>change(0,+e.target.value)}><option value="0">Desligado</option><option value="1">Ligado</option><option value="2">Desligar à noite</option></select></label>
 {num(1,'Brilho · %',1,100)}{num(2,'Rotação · segundos',3,60)}
 {['Ambiente','Luz e orvalho','Sistema'].map((l,i)=><label key={l}><input type="checkbox" checked={!!(v[3]&(1<<i))} onChange={()=>change(3,v[3]^(1<<i))}/> {l}</label>)}
 </fieldset><fieldset disabled={busy}><legend>Noite · Lisboa e conforto</legend>
 {hours(4,'Início')}{hours(5,'Fim')}{num(6,'Mín. °C',0,49)}{num(7,'Máx. °C',1,50)}{num(8,'Mín. HR %',1,99)}{num(9,'Máx. HR %',2,100)}
 </fieldset><fieldset disabled={busy}><legend>Calibração · só para novas leituras</legend>
 {num(10,'Correção °C',-5,5,10)}{num(11,'Correção HR · pp',-15,15)}{num(12,'ADC escuro',0,3995)}{num(13,'ADC claro',100,4095)}
 <div className="cl-tabs">{([[12,'escuro'],[13,'claro']] as const).map(([i,l])=><button type="button" key={i} disabled={s.raw===null} onClick={()=>{const n=calibrate(i,s.raw!);change(i,n);say('Lido '+s.raw+'. Proposto '+n+' para '+l+'. Guarda no fim.')}}>Usar a leitura atual como {l}</button>)}</div>
 <small>Tapa o sensor e usa a leitura como escuro. Depois acende a luz mais forte do quarto e usa como claro. Espera que o ADC bruto mude antes de carregar.</small>
 </fieldset><p>Os limites aplicados recalculam os indicadores históricos. A recolha continua com o ecrã desligado. Pedidos pendentes são enviados quando o ESP32 voltar.</p>
 <div className="cl-tabs"><button type="button" disabled={busy} onClick={()=>{set({v:defaults,version:s.version});say('Guarda para repor as definições.')}}>Repor valores</button>
 <button type="button" disabled={busy} onClick={()=>{set(undefined);say('')}}>Cancelar</button>
 <button disabled={!edit||busy||!s.enabled} aria-pressed={!!edit}>{busy?'A guardar…':'Guardar'}</button></div><p role="status">{note}</p></form></details>
}
