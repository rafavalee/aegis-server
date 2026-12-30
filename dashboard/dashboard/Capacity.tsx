import {useEffect,useState} from 'react';

type Data={forecast:{state:'insufficient'|'ready';days:number;free?:number;perDay?:number;limit?:number;full?:number|null;soonest?:number|null;latest?:number|null};
  databases:{name:string;bytes:number;days:number;perMonth:number|null;series:number[]}[];docker:{kind:string;bytes:number;free:number|null}[];
  disks:{name:string;hours:number|null;wear:number|null;bad:number|null;temperature:number|null;hottest:number|null;days:number;badBefore:number|null}[]};
const number=new Intl.NumberFormat('pt-PT',{maximumFractionDigits:1}),size=(n:number)=>{const g=Math.abs(n)>=1024**3;return number.format(n/1024**(g?3:2))+(g?' GiB':' MiB');};
const v=(n:number|null,unit:string)=>n===null?'—':number.format(n)+unit;

function Spark({values}:{values:number[]}){
  if(values.length<7)return null;
  const low=Math.min(...values),span=Math.max(...values)-low||1;
  return <svg className="cp-spark" viewBox="0 0 100 24" preserveAspectRatio="none" aria-hidden="true"><polyline points={values.map((y,i)=>i*100/(values.length-1)+','+(22-20*(y-low)/span)).join(' ')}/></svg>;
}
export default function Capacity(){
  const [data,set]=useState<Data|null>();
  useEffect(()=>{
    const controller=new AbortController();
    fetch('/api/intelligence/capacidade',{signal:controller.signal}).then(async r=>set(r.ok?await r.json():null)).catch(()=>{if(!controller.signal.aborted)set(null);});
    return ()=>controller.abort();
  },[]);
  if(!data)return <div className="access-panel nexus"><h2>Capacidade</h2><p role="status">{data===null?'Capacidade indisponível.':'A calcular…'}</p></div>;
  const f=data.forecast;
  return <div className="access-panel nexus">
    <h2>Capacidade</h2>
    <p>{f.state==='insufficient'?`Previsão de disco: precisa de 14 dias de registo e tem ${f.days}.`:f.full!=null?`Ao ritmo dos últimos ${f.days} dias, o disco enche daqui a cerca de ${f.full} dias${f.soonest!=null?', ou '+f.soonest+' no pior caso habitual':''}.`:
      `Sem sinais de o disco encher nos próximos ${f.limit} dias, ao ritmo dos últimos ${f.days}.`}{f.free!==undefined&&' Livre: '+number.format(f.free)+' GiB.'}</p>
    <h3>Bases de dados</h3>
    {data.databases.length?<ul className="nexus-list">{data.databases.map(d=><li key={d.name}><strong>{d.name}</strong><span>{size(d.bytes)}<small>agora</small></span>
      <span>{d.perMonth===null?'—':(d.perMonth>0?'+':'')+size(d.perMonth)}<small>por mês</small></span><Spark values={d.series}/></li>)}</ul>:<p>Ainda sem medições.</p>}
    {!!data.docker.length&&<><h3>Docker</h3><ul className="nexus-list">{data.docker.map(d=><li key={d.kind}><strong>{d.kind}</strong><span>{size(d.bytes)}<small>ocupado</small></span><span>{d.free===null?'—':size(d.free)}<small>sem uso atual</small></span></li>)}</ul>
      <small>Sem uso atual não quer dizer que se possa apagar: inclui versões guardadas para voltar atrás.</small></>}
    <h3>Discos</h3>
    {data.disks.length?<ul className="nexus-list">{data.disks.map(d=><li key={d.name}><strong>{d.name}<small>{d.hours===null?'':number.format(d.hours/24)+' dias ligado'}</small></strong><span>{v(d.wear,' %')}<small>desgaste</small></span>
      <span className={d.bad!==null&&d.badBefore!==null&&d.bad>d.badBefore?'iq-warn':''}>{v(d.bad,'')}<small>setores ou erros</small></span><span>{v(d.temperature,' °C')}<small>{d.hottest===null?'temperatura':'máximo '+d.hottest+' °C'}</small></span></li>)}</ul>:
      <p>Sem dados. Precisa do smartmontools no servidor.</p>}
    <small>Uma leitura por dia, guardada durante 400 dias. A tendência das bases precisa de uma semana.</small>
  </div>;
}
