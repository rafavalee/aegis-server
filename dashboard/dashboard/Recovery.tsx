import {useEffect, useState} from 'react';

type Report = {
  measured:number; result:'failed'|'success'|'unknown'; alerts:string[]; count:number;
  history:{id:string; at:number; full:boolean}[]; pc:number|null; bytes:number;
  published:number; verified:boolean; timer:boolean;
};
const date = (seconds:number) => new Date(seconds*1000).toLocaleString('pt-PT',{timeZone:'UTC',dateStyle:'short',timeStyle:'short'});
const status = {success:'Concluída',failed:'Falhou',unknown:'Sem registo neste arranque'};
export default function Recovery() {
  const [report,setReport]=useState<Report|null>();
  useEffect(()=>{
    const controller=new AbortController();
    let timer:number;
    async function refresh(){
      try {
        const res=await fetch('/api/servidor/recovery',{signal:controller.signal});
        if (!res.ok) throw Error();
        setReport(await res.json());
      } catch { if(!controller.signal.aborted) setReport(null); }
      finally { if(!controller.signal.aborted) timer=window.setTimeout(refresh,60000); }
    }
    refresh();
    return ()=>{controller.abort();window.clearTimeout(timer);};
  },[]);
  return <section className="host-section">
    <div className="section-heading"><h2>Recovery · Chérie</h2>
      {report && <small>Recolha de {date(report.measured)} UTC</small>}</div>
    {!report ? <p role="status">{report===null?'Sem dados de recuperação disponíveis.':'A consultar cópias…'}</p> : <>
      {report.alerts.map(message=><p className="notice" role="status" key={message}>{message}</p>)}
      <div className="table-wrap" tabIndex={0} role="group" aria-label="Tabela, desliza para o lado"><table><tbody>
        <tr><th>Serviço no ASUS</th><td>{status[report.result]} · agendamento {report.timer?'ativo':'inativo'}</td></tr>
        <tr><th>Arquivo encriptado</th><td>{date(report.published)} UTC · {(report.bytes/1024).toLocaleString('pt-PT',{maximumFractionDigits:1})} KiB</td></tr>
        <tr><th>SHA-256 do arquivo</th><td>{report.verified?'Corresponde ao manifesto':'Falhou'}</td></tr>
        <tr><th>Cópia no PC</th><td>{report.pc?'Confirmada em '+date(report.pc)+' UTC':'Sem confirmação para este arquivo'}</td></tr>
      </tbody></table></div>
      <details><summary style={{cursor:'pointer',paddingBlock:'1rem'}}>{report.count} snapshots · histórico recente</summary>
      <div className="table-wrap" tabIndex={0} role="group" aria-label="Tabela, desliza para o lado"><table><thead><tr><th>UTC</th><th>ID</th><th>Conteúdo previsto</th></tr></thead>
        <tbody>{report.history.map(s=><tr key={s.id}><td>{date(s.at)}</td><td><code>{s.id}</code></td>
          <td>{s.full?'PostgreSQL, código e configuração':'PostgreSQL'}</td></tr>)}</tbody></table></div></details>
    </>}
  </section>;
}
