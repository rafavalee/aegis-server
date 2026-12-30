import {useEffect,useState} from 'react';
import {reportText} from './insights.mjs';
import {ruleName} from './diagnose.mjs';
import Periods from './Periods';
import Capacity from './Capacity';
import Services from './Services';
import Diagnoses,{type Diagnosis} from './Diagnoses';

type Metric={id:string;name:string;unit:string;state:'normal'|'anomaly'|'insufficient';value?:number;usual?:number;samples:number};
type Report={at:number;metrics:Metric[];disk:{perDay:number;daysLeft:number|null}|null;diagnoses:Diagnosis[];learned:{a:string;b:string;hits:number;total:number}[];
  suggestions:{title:string;action:string;level:string}[];sources:Record<string,boolean>;summary:{newIncidents:number;open:number;resolved:number;devices:number|null;online:number|null}};
const n=(v?:number)=>v===undefined?'—':v.toFixed(1);

export default function Intelligence(){
  const [data,set]=useState<Report|null>();
  const [saved,setSaved]=useState<{kind:string;day:string}[]>([]);
  useEffect(()=>{
    const controller=new AbortController();
    let timer:number;
    async function refresh(){
      try{
        const response=await fetch('/api/intelligence',{signal:controller.signal});
        set(response.ok?await response.json():null);
        const list=await fetch('/api/intelligence/relatorios',{signal:controller.signal});
        if(list.ok)setSaved(await list.json());
      }catch{if(!controller.signal.aborted)set(null);}
      finally{if(!controller.signal.aborted)timer=window.setTimeout(refresh,60000);}
    }
    refresh();
    return ()=>{controller.abort();window.clearTimeout(timer);};
  },[]);
  function download(){
    if(!data)return;
    const url=URL.createObjectURL(new Blob([reportText(data)],{type:'text/markdown'}));
    const a=document.createElement('a');a.href=url;a.download='aegis-relatorio.md';a.click();
    URL.revokeObjectURL(url);
  }
  return <section className="access-view">
    <span className="eyebrow">Análise local · experimental</span>
    <h1>Intelligence</h1>
    <p>Compara as medições com o habitual, procura causas prováveis para os incidentes e sugere o que verificar. Usa só estatística e regras, no teu servidor.</p>
    {data===undefined&&<p>A analisar…</p>}
    {data===null&&<p role="status">Análise indisponível.</p>}
    {data&&<>
      <div className="access-panel nexus">
        <h2>Últimas 24 horas</h2>
        <div className="iq-stats">
          <span>Incidentes novos<b>{data.sources.incidents?data.summary.newIncidents:'—'}</b></span>
          <span>Abertos<b>{data.sources.incidents?data.summary.open:'—'}</b></span>
          <span>Resolvidos<b>{data.sources.incidents?data.summary.resolved:'—'}</b></span>
          <span>Tailnet online<b>{data.summary.online??'—'}</b></span>
        </div>
        <button type="button" className="command-trigger" onClick={download}>Descarregar relatório</button>
      </div>
      <Diagnoses list={data.diagnoses} ready={data.sources.incidents}/>
      <div className="access-panel nexus">
        <h2>Anomalias</h2>
        <ul className="nexus-list">{data.metrics.map(m=><li key={m.id}>
          <strong>{m.name}</strong>
          <span className={m.state==='anomaly'?'iq-warn':m.state==='normal'?'nexus-up':''}>{m.state==='anomaly'?'Fora do habitual':m.state==='normal'?'Normal':'A recolher dados'}</span>
          <span>{n(m.value)} {m.value!==undefined&&m.unit}<small>última hora</small></span>
          <span>{n(m.usual)} {m.usual!==undefined&&m.unit}<small>habitual</small></span>
        </li>)}</ul>
        <small>{data.disk?(data.disk.daysLeft===null?'Espaço em disco sem descida relevante.':'Ao ritmo atual, o disco dura cerca de '+data.disk.daysLeft+' dias.'):'Previsão de disco: precisa de um dia de histórico.'}</small>
      </div>
      <Periods/>
      <Services/>
      <Capacity/>
      <div className="access-panel nexus">
        <h2>Sugestões</h2>
        {!data.suggestions.length&&<p>Sem sugestões neste momento.</p>}
        <ul className="nexus-changes">{data.suggestions.map((s,i)=><li key={i}><strong>{s.title}</strong><br/>{s.action}</li>)}</ul>
      </div>
      <div className="access-panel nexus">
        <h2>Costumam acontecer juntos</h2>
        {!data.learned.length&&<p>Ainda sem repetições suficientes. Precisa de pelo menos três.</p>}
        <ul className="nexus-changes">{data.learned.map(p=><li key={p.a+p.b}><strong>{ruleName(p.a)}</strong> e depois <strong>{ruleName(p.b)}</strong> · {p.hits} de {p.total} vezes</li>)}</ul>
        <small>Em menos de 5 minutos e com mais frequência do que o acaso. Não prova que um causou o outro. Memória local de 90 dias.</small>
      </div>
      <div className="access-panel nexus">
        <h2>Relatórios guardados</h2>
        {!saved.length&&<p>O primeiro fica pronto às 7h.</p>}
        <ul className="nexus-changes">{saved.slice(0,14).map(r=><li key={r.kind+r.day}><a href={'/api/intelligence/relatorios/'+r.kind+'/'+r.day+'?ver=1'}>{r.kind==='diario'?'Diário':r.kind==='semanal'?'Semanal':'Mensal'} · {r.day.split('-').reverse().join('/')}</a> <a href={'/api/intelligence/relatorios/'+r.kind+'/'+r.day} aria-label={'.md, descarregar o texto de '+r.day}><small>.md</small></a></li>)}</ul>
        <small>Todos os dias a partir das 7h, às segundas um resumo da semana e no dia 1 o do mês. Abre um para o ler ou guardar em PDF. Ficam só no servidor, durante 90 dias.</small>
      </div>
    </>}
  </section>;
}
