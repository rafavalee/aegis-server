import {useEffect,useState} from 'react';
type Row={at:number;who:string;what:string;kind:string};
const time=(s:number)=>new Date(s*1000).toLocaleString('pt-PT',{dateStyle:'short',timeStyle:'short'});
export default function Trail(){
  const [rows,set]=useState<Row[]|null>();
  const [all,more]=useState(false);
  useEffect(()=>{
    const controller=new AbortController();
    fetch('/api/alteracoes',{signal:controller.signal}).then(async r=>set(r.ok?await r.json():null)).catch(()=>{});
    return ()=>controller.abort();
  },[]);
  // As contas de leitura não têm acesso a esta lista.
  if(!rows)return null;
  return <section className="shield-check"><h2>Registo de alterações</h2>
    {!rows.length?<p>Ainda sem alterações desde que este registo existe.</p>:
    <div className="table-wrap" tabIndex={0} role="group" aria-label="Tabela, desliza para o lado"><table><thead><tr>{['Quando','Quem','O quê'].map(h=><th key={h}>{h}</th>)}</tr></thead>
      <tbody>{rows.slice(0,all?200:12).map((r,i)=><tr key={i}><td>{time(r.at)}</td><td>{r.who}</td><td>{r.what}</td></tr>)}</tbody></table></div>}
    {rows.length>12&&!all&&<button type="button" className="command-trigger" onClick={()=>more(true)}>Ver as {rows.length}</button>}
    <small>O que mudou no dashboard, as recuperações feitas no terminal, as decisões da Autonomy e as versões instaladas. Guarda a ação, nunca o conteúdo, durante 400 dias.</small></section>;
}
