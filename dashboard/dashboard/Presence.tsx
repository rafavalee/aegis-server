import {vendorTotals,week,days} from './presence.mjs';
import type {Count,Device} from './nexus-view';

const names=['seg','ter','qua','qui','sex','sáb','dom'];
const number=new Intl.NumberFormat('pt-PT',{maximumFractionDigits:1});

export default function Presence({counts,devices}:{counts:Count[];devices:Device[]}){
  const rows=days(counts),cells=week(counts),top=Math.max(1,...cells.flat().map(v=>v??0));
  const samples=counts.reduce((n,c)=>n+c.samples,0),router=counts.reduce((n,c)=>n+c.router,0);
  const vendors=vendorTotals(devices),most=Math.max(1,...vendors.map(v=>v[1]));
  return <section className="access-panel nexus">
    <h2>Nexus · análise</h2>
    {counts.length<24?<p>A recolher. Os gráficos aparecem quando houver 24 horas com dados. Já há {counts.length}.</p>:<>
      <h3>Equipamentos presentes por hora</h3>
      <div className="nx-heat-scroll" tabIndex={0} role="group" aria-label="Tabela, desliza para o lado"><table className="nx-heat"><thead><tr><th scope="col"><span className="nx-sr">Dia</span></th>
        {Array.from({length:24},(_,h)=><th key={h} scope="col">{h%3?<span className="nx-sr">{h} h</span>:h}</th>)}</tr></thead>
        <tbody>{cells.map((line,d)=><tr key={d}><th scope="row">{names[d]}</th>{line.map((v,h)=>{
          const label=names[d]+', '+h+' h: '+(v===null?'sem dados':'média de '+number.format(v)+' equipamentos');
          return <td key={h} title={label}><i style={v===null?undefined:{background:'color-mix(in srgb, var(--accent) '+Math.round(8+92*v/top)+'%, var(--surface))'}} className={v===null?'empty':''}/><span className="nx-sr">{v===null?'sem dados':number.format(v)}</span></td>;
        })}</tr>)}</tbody></table></div>
      <small>Média até 5 semanas. Cor mais forte: mais equipamentos, no máximo {number.format(top)}. Contorno: sem dados. O router e o servidor não contam.</small>
      <h3>Por dia</h3>
      <div className="nx-heat-scroll" tabIndex={0} role="group" aria-label="Tabela, desliza para o lado"><table className="nx-days"><thead><tr><th scope="col">Dia</th><th scope="col">Média</th><th scope="col">Máximo</th><th scope="col">Horas com dados</th></tr></thead>
        <tbody>{rows.slice(-7).reverse().map(r=><tr key={r.day}><th scope="row">{r.day}</th><td>{number.format(r.mean)}</td><td>{r.peak}</td><td>{r.hours}</td></tr>)}</tbody></table></div>
      <p>O servidor viu o router em <strong>{number.format(100*router/samples)} %</strong> das recolhas. As horas em que esteve desligado não entram nesta conta.</p>
    </>}
    <h3>Por fabricante</h3>
    <ul className="nx-bars">{vendors.map(([name,n])=><li key={name}><span>{name}</span><i style={{width:100*n/most+'%'}}/><b>{n}</b></li>)}</ul>
    <small>Só são guardadas contagens, durante 35 dias. Sem fonte de tráfego, o consumo de Internet não é estimado.</small>
  </section>;
}
