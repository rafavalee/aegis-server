import {useEffect,useState,type FormEvent} from 'react';

type Person={name:string;areas:string[];apps:string[]|null;mfa:boolean;created:number|null};
type Data={accounts:Person[];areas:string[];profiles:Record<string,string[]>;apps:{id:string;name:string}[];code:boolean};
type Draft={action:'criar'|'permissoes'|'palavra-passe'|'remover';name:string;areas:string[];apps:string[]|null};
const names:Record<string,string>={core:'Core',atmosphere:'Atmosphere',link:'Rede de casa e aplicações',pihole:'Shield e domínios visitados',apps:'Só as aplicações',intel:'Intelligence',autonomy:'Autonomy',ensaios:'Ensaios'};
const profiles:Record<string,string>={convidado:'Convidado',familiar:'Familiar',tecnico:'Técnico'};
const titles={criar:'Nova conta',permissoes:'Mudar permissões de ','palavra-passe':'Nova palavra-passe para ',remover:'Remover '};
const flip=(list:string[],x:string)=>list.includes(x)?list.filter(y=>y!==x):[...list,x];

export default function People(){
  const [data,set]=useState<Data|null>();
  const [draft,edit]=useState<Draft|null>(null);
  const [password,setPassword]=useState('');
  const [own,setOwn]=useState('');
  const [code,setCode]=useState('');
  const [message,say]=useState('');
  const [busy,wait]=useState(false);
  useEffect(()=>{
    const controller=new AbortController();
    fetch('/api/contas',{signal:controller.signal}).then(async r=>set(r.ok?await r.json():null)).catch(()=>{});
    return ()=>controller.abort();
  },[]);
  if(!data)return null;
  const start=(d:Draft|null)=>{edit(d);setPassword('');setOwn('');setCode('');say('');};
  async function save(e:FormEvent){
    e.preventDefault();if(!draft)return;
    wait(true);say('');
    try{
      const {action,name,areas,apps}=draft,rights=action==='criar'||action==='permissoes';
      const r=await fetch('/api/contas',{method:'POST',headers:{'Content-Type':'application/json','X-Aegis-Action':'contas'},signal:AbortSignal.timeout(15000),
        body:JSON.stringify({action,name,...(rights?{areas,apps:areas.some(a=>a==='apps'||a==='link')?apps:null}:{}),...(action==='criar'||action==='palavra-passe'?{password}:{}),confirm:own,...(data!.code?{code}:{})})});
      const v=await r.json().catch(()=>null);
      if(!r.ok){setCode('');say(v?.error??'Não foi possível guardar.');}
      else{set(v);start(null);say(action==='criar'?'Conta criada, só de leitura.':action==='remover'?'Conta removida e sessões terminadas.':'Guardado.');}
    }catch{say('Não foi possível guardar.');}
    wait(false);
  }
  return <section className="shield-check people"><h2>Contas</h2>
    {!data.accounts.length?<p>Só existe a conta principal.</p>:<div className="table-wrap" tabIndex={0} role="group" aria-label="Tabela, desliza para o lado"><table><thead><tr>{['Conta','Vê','Segundo fator',''].map((h,i)=><th key={i}>{h}</th>)}</tr></thead>
      <tbody>{data.accounts.map(a=><tr key={a.name}><td>{a.name}</td><td>{a.areas.map(x=>names[x]).join(', ')}{a.apps&&<small> · {a.apps.map(id=>data.apps.find(p=>p.id===id)?.name).join(', ')||'nenhuma aplicação'}</small>}</td><td>{a.mfa?'Ligado':'Desligado'}</td>
        <td className="fl-actions"><button type="button" onClick={()=>start({action:'permissoes',name:a.name,areas:a.areas,apps:a.apps})}>Permissões</button><button type="button" onClick={()=>start({action:'palavra-passe',name:a.name,areas:[],apps:null})}>Palavra-passe</button><button type="button" onClick={()=>start({action:'remover',name:a.name,areas:[],apps:null})}>Remover</button></td></tr>)}</tbody></table></div>}
    {!draft&&<button type="button" className="command-trigger" onClick={()=>start({action:'criar',name:'',areas:data.profiles.convidado,apps:null})}>Nova conta</button>}
    {draft&&<form onSubmit={save} autoComplete="off"><h3>{titles[draft.action]}{draft.action!=='criar'&&draft.name}</h3>
      {draft.action==='criar'&&<label>Nome <input value={draft.name} required maxLength={24} pattern="[a-z][a-z0-9_\-]{1,23}" title="Letras minúsculas, números, - ou _" autoCapitalize="none" onChange={e=>edit({...draft,name:e.target.value})}/></label>}
      {(draft.action==='criar'||draft.action==='permissoes')&&<>
        <div className="fl-actions" role="group" aria-label="Perfis prontos">{Object.entries(data.profiles).map(([k,v])=><button type="button" key={k} onClick={()=>edit({...draft,areas:v})}>{profiles[k]??k}</button>)}</div>
        <fieldset><legend>O que pode ver</legend>{data.areas.map(a=><label key={a}><input type="checkbox" checked={draft.areas.includes(a)} onChange={()=>edit({...draft,areas:flip(draft.areas,a)})}/> {names[a]??a}</label>)}</fieldset>
        {draft.areas.some(a=>a==='apps'||a==='link')&&<fieldset><legend>Aplicações</legend><label><input type="checkbox" checked={draft.apps===null} onChange={e=>edit({...draft,apps:e.target.checked?null:[]})}/> Todas</label>
          {draft.apps!==null&&data.apps.map(a=><label key={a.id}><input type="checkbox" checked={draft.apps!.includes(a.id)} onChange={()=>edit({...draft,apps:flip(draft.apps!,a.id)})}/> {a.name}</label>)}</fieldset>}
        {draft.areas.some(a=>a==='link'||a==='pihole')&&<p className="iq-warn">Mostra quem está em casa ou os domínios visitados.</p>}</>}
      {(draft.action==='criar'||draft.action==='palavra-passe')&&<label>Palavra-passe da conta, 16 caracteres ou mais <input type="password" autoComplete="new-password" required minLength={16} value={password} onChange={e=>setPassword(e.target.value)}/></label>}
      <label>A tua palavra-passe, para confirmar <input type="password" autoComplete="current-password" required value={own} onChange={e=>setOwn(e.target.value)}/></label>
      {data.code&&<label>Código de 6 dígitos, um novo <input inputMode="numeric" autoComplete="one-time-code" required pattern="[0-9 ]{6,8}" maxLength={8} value={code} onChange={e=>setCode(e.target.value)}/></label>}
      <div className="fl-actions"><button disabled={busy}>{draft.action==='remover'?'Remover a conta':'Guardar'}</button><button type="button" onClick={()=>start(null)}>Cancelar</button></div></form>}
    {message&&<p role="status">{message}</p>}
    <small>Estas contas só leem. Cada aplicação mantém o seu próprio login: isto decide o que aparece aqui, não quem entra nela. O segundo fator de cada conta liga-se no servidor, com contas.py.</small></section>;
}
