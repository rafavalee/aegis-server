import {diagnose} from './diagnostics.mjs';

const time=(s:number)=>new Date(s*1000).toLocaleString('pt-PT');
const pct=(v:number|null)=>v===null?'—':v.toFixed(1)+' %';

export default function Diagnostics({status,rows,now}:{status:unknown;rows:unknown;now:number}){
  const d=diagnose(status,rows,now);
  return <details className="diag">
    <summary>Diagnóstico do ESP32　·　Wi-Fi {d.signal??'—'}　·　Receção {pct(d.reception)}</summary>
    <div className="iq-stats">
      <span>Último sinal<b>{d.age===null?'—':d.age<120?d.age+' s':Math.round(d.age/60)+' min'}</b></span>
      <span>Força do Wi-Fi<b>{d.rssi===null?'—':d.rssi+' dBm'}</b></span>
      <span>Falhas do sensor<b>{pct(d.sensorErrors)}</b></span>
      <span>Arrancou em<b className="diag-date">{d.bootedAt===null?'—':time(d.bootedAt)}</b></span>
    </div>
    <h3>Interrupções nas últimas 24 h</h3>
    {!d.gaps.length&&<p>Nenhuma interrupção de 3 minutos ou mais.</p>}
    <ul className="nexus-changes">{d.gaps.map(g=><li key={g.from}>{time(g.from)} · {g.minutes} min sem leituras</li>)}</ul>
  </details>;
}
