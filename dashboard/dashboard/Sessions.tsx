import {useEffect,useState} from 'react';
type Session={current:boolean;account:string|null;device:string;start:number;seen:number;expires:number};
const time=(ms:number)=>new Date(ms).toLocaleString('pt-PT',{dateStyle:'short',timeStyle:'short'});
export default function Sessions(){
  const [list,set]=useState<Session[]|null>();
  const [message,say]=useState('');
  useEffect(()=>{
    const controller=new AbortController();
    fetch('/api/sessoes',{signal:controller.signal}).then(async r=>set(r.ok?await r.json():null)).catch(()=>{});
    return ()=>controller.abort();
  },[]);
  async function end(){
    say('');
    try{
      const r=await fetch('/api/sessoes/terminar',{method:'POST',headers:{'Content-Type':'application/json','X-Aegis-Action':'sessoes'},body:'{}',signal:AbortSignal.timeout(8000)});
      if(!r.ok)return say('Não foi possível terminar.');
      set(await r.json());say('As outras sessões terminaram.');
    }catch{say('Não foi possível terminar.');}
  }
  // As contas de leitura não têm acesso a esta lista.
  if(!list)return null;
  return <section className="shield-check"><h2>Sessões abertas</h2>
    <div className="table-wrap" tabIndex={0} role="group" aria-label="Tabela, desliza para o lado"><table><thead><tr>{['Dispositivo','Conta','Entrou','Último pedido','Acaba'].map(h=><th key={h}>{h}</th>)}</tr></thead>
      <tbody>{list.map((s,i)=><tr key={i}><td>{s.device}{s.current&&' · esta'}</td><td>{s.account??'Principal'}</td><td>{time(s.start)}</td><td>{time(s.seen)}</td><td>{time(s.expires)}</td></tr>)}</tbody></table></div>
    {list.some(s=>!s.current)&&<button type="button" className="command-trigger" onClick={end}>Terminar todas as outras</button>}
    {message&&<p role="status">{message}</p>}
    <small>O nome do dispositivo é o que o browser diz ser. Se não reconheceres uma sessão, termina-a e muda a palavra-passe.</small></section>;
}
