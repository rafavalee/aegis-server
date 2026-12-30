import {useEffect,useState} from 'react';

type Trust='insuficiente'|'parcial'|'boa';
type Metric={id:string;name:string;unit:string;now:number|null;old:number|null;max:number|null;change:number|null};
type Data={first:number|null;compare:{days:number;hours:number;trust:Trust;before:Trust;metrics:Metric[]}[];
  profile:{cells:(number|null)[][];byHour:(number|null)[];weeks:number;ready:boolean};
  growth:{state:'insufficient'|'normal'|'unusual';today?:number;usual?:number;days:number};
  availability:{days:number;known:number;services:{rule:string;name:string;share:number;minutes:number;times:number}[]}[]};
const number=new Intl.NumberFormat('pt-PT',{maximumFractionDigits:1}),share=new Intl.NumberFormat('pt-PT',{style:'percent',minimumFractionDigits:1,maximumFractionDigits:2});
const f=(v:number|null|undefined,unit='')=>v===null||v===undefined?'—':number.format(v)+(unit?' '+unit:'');
const names=['seg','ter','qua','qui','sex','sáb','dom'];

export default function Periods(){
  const [data,set]=useState<Data|null>();
  const [days,setDays]=useState(7);
  useEffect(()=>{
    const controller=new AbortController();
    let timer:number;
    async function refresh(){
      try{const r=await fetch('/api/intelligence/periodos',{signal:controller.signal});set(r.ok?await r.json():null);}
      catch{if(!controller.signal.aborted)set(null);}
      if(!controller.signal.aborted)timer=window.setTimeout(refresh,600000);
    }
    refresh();
    return ()=>{controller.abort();window.clearTimeout(timer);};
  },[]);
  if(!data)return <div className="access-panel nexus"><h2>Períodos</h2><p role="status">{data===null?'Períodos indisponíveis.':'A calcular…'}</p></div>;
  const c=data.compare.find(x=>x.days===days)!,a=data.availability.find(x=>x.days===days)!,top=Math.max(1,...data.profile.cells.flat().map(v=>v??0));
  return <>
    <div className="access-panel nexus">
      <h2>Períodos</h2>
      <div className="nx-tools"><div role="group" aria-label="Período">{[7,30,90].map(d=><button key={d} aria-pressed={d===days} onClick={()=>setDays(d)}>{d} dias</button>)}</div>
        {data.first!==null&&<a className="action-link" href="/api/intelligence/metricas.csv">Exportar CSV</a>}</div>
      {c.trust==='insuficiente'?<p>Ainda não chega para este período: {c.hours} de {c.days*24} horas medidas.</p>:<ul className="nexus-list">{c.metrics.map(m=><li key={m.id}>
        <strong>{m.name}</strong><span>{f(m.now,m.unit)}<small>média</small></span><span>{f(m.max,m.unit)}<small>máximo</small></span>
        <span>{m.change===null?'—':(m.change>0?'+':'')+f(m.change,m.unit)}<small>face ao período anterior</small></span></li>)}</ul>}
      <small>{c.trust==='parcial'&&'Confiança parcial: '+c.hours+' de '+c.days*24+' horas medidas. '}{c.trust!=='insuficiente'&&c.before==='insuficiente'&&'Sem período anterior completo para comparar. '}Médias por hora, guardadas durante 400 dias.</small>
    </div>
    <div className="access-panel nexus">
      <h2>Disponibilidade</h2>
      {!a.services.length?<p>Precisa de pelo menos um dia de registo.</p>:<ul className="nexus-list">{a.services.map(s=><li key={s.rule}><strong>{s.name}</strong>
        <span>{share.format(s.share)}<small>do tempo</small></span><span>{s.times}<small>{s.times===1?'interrupção':'interrupções'}</small></span><span>{s.minutes} min<small>em baixo</small></span></li>)}</ul>}
      <small>{a.known<a.days&&'O registo tem '+a.known+' dias. '}Tempo sem incidente aberto no Shield. Não mede a experiência de cada visitante.</small>
    </div>
    <div className="access-panel nexus">
      <h2>Quando é que o servidor trabalha mais</h2>
      {!data.profile.ready?<p>Precisa de duas semanas para mostrar um padrão.</p>:<div className="nx-heat-scroll" tabIndex={0} role="group" aria-label="Tabela, desliza para o lado"><table className="nx-heat"><thead><tr><th scope="col"><span className="nx-sr">Dia</span></th>
        {Array.from({length:24},(_,h)=><th key={h} scope="col">{h%3?<span className="nx-sr">{h} h</span>:h}</th>)}</tr></thead>
        <tbody>{data.profile.cells.map((line,d)=><tr key={d}><th scope="row">{names[d]}</th>{line.map((v,h)=><td key={h} title={names[d]+', '+h+' h: '+(v===null?'sem dados':f(v,'% de CPU'))}>
          <i style={v===null?undefined:{background:'color-mix(in srgb, var(--accent) '+Math.round(8+92*v/top)+'%, var(--surface))'}} className={v===null?'empty':''}/><span className="nx-sr">{f(v)}</span></td>)}</tr>)}</tbody></table></div>}
      <p>{data.growth.state==='insufficient'?'Crescimento do disco: ainda a aprender o ritmo habitual, '+data.growth.days+' de 5 dias.':data.growth.state==='unusual'?
        'O disco perdeu '+f(data.growth.today,'GiB')+' nas últimas 24 horas. O habitual é '+f(data.growth.usual,'GiB')+'. Vê backups e imagens Docker.':'O disco cresce ao ritmo habitual.'}</p>
      <small>CPU média por hora, em Lisboa.</small>
    </div>
  </>;
}
