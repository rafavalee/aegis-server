import {useState} from 'react';
import {time,title,trusts,type Device,type Event,type Trust} from './nexus-view';

const labels={novo:'Visto pela primeira vez',presente:'Entrou na rede',ausente:'Deixou de ser observado',endereco:'Novo endereço',classificado:'Classificado'};
function describe(e:Event){
  if(e.kind==='ausente'&&e.detail)return labels.ausente+', última prova em '+time(Number(e.detail));
  if(e.kind==='endereco')return labels.endereco+' '+e.detail;
  if(e.kind==='classificado')return labels.classificado+' como '+trusts[e.detail as Trust].toLowerCase();
  return labels[e.kind];
}
// Uma folha de cálculo executa texto começado por estes sinais.
const cell=(v:string)=>'"'+(/^[=+\-@\t\r]/.test(v)?"'"+v:v).replaceAll('"','""')+'"';

export default function Timeline({events,devices}:{events:Event[];devices:Device[]}){
  const [kind,setKind]=useState('');
  const [limit,setLimit]=useState(20);
  const names=new Map(devices.flatMap(d=>[d,...d.also]).map(d=>[d.id,title(d)]));
  const list=events.filter(e=>!kind||e.kind===kind);
  function save(format:'csv'|'json'){
    const rows=list.map(e=>({data:new Date(e.at*1000).toISOString(),equipamento:names.get(e.device)??'',evento:describe(e)}));
    const body=format==='json'?JSON.stringify(rows,null,2):'\ufeffdata,equipamento,evento\r\n'+rows.map(r=>[r.data,r.equipamento,r.evento].map(cell).join(',')).join('\r\n');
    const url=URL.createObjectURL(new Blob([body],{type:format==='json'?'application/json':'text/csv'}));
    const link=document.createElement('a');
    link.href=url;link.download='AEGIS-Nexus.'+format;link.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
  }
  return <section className="access-panel nexus">
    <h2>Nexus · timeline</h2>
    <div className="nx-tools">
      <label>Mostrar <select value={kind} onChange={e=>setKind(e.target.value)}><option value="">todos os eventos</option>
        {Object.entries(labels).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
      {!!list.length&&<div><button onClick={()=>save('csv')}>Exportar CSV</button><button onClick={()=>save('json')}>Exportar JSON</button></div>}
    </div>
    {list.length?<ul className="nexus-changes nx-events">{list.slice(0,limit).map(e=><li key={e.id}>
      <time>{time(e.at)}</time><strong>{names.get(e.device)??'Equipamento'}</strong><span>{describe(e)}</span></li>)}</ul>:
      <p>Sem eventos. As entradas e saídas só ficam guardadas nos equipamentos em que ligares essa opção.</p>}
    {list.length>limit&&<button onClick={()=>setLimit(limit+50)}>Mostrar mais</button>}
    <small>Eventos guardados durante 30 dias, entradas e saídas durante 7.</small>
  </section>;
}
