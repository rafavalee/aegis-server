import {useEffect,useRef,useState,type FormEvent} from 'react';

type Entry={name:string;path:string;folder:boolean;bytes:number|null;at:number|null;id:string|null};
type Version={id:string;at:number;bytes:number|null};
async function read<T>(url:string,signal:AbortSignal):Promise<T>{
  const response=await fetch(url,{signal}),result=await response.json().catch(()=>null);
  if(!response.ok||result===null)throw new Error(result?.error||'Dados indisponíveis.');
  return result;
}
export function parse(xml:string,folder:string|null):Entry[]{
  const doc=new DOMParser().parseFromString(xml,'application/xml');
  if(doc.documentElement.namespaceURI!=='DAV:'||doc.documentElement.localName!=='multistatus')throw new Error('Resposta WebDAV inválida.');
  const entries:Entry[]=[];
  for(const row of Array.from(doc.getElementsByTagNameNS('DAV:','response'))){
    const text=(name:string,space='DAV:')=>row.getElementsByTagNameNS(space,name)[0]?.textContent??null,href=text('href');
    if(!href)continue;
    const parts=new URL(href,'http://localhost').pathname.split('/').filter(Boolean);
    if(parts.length<4||parts.slice(0,3).join('/')!=='remote.php/dav/files')continue;
    const path=parts.slice(4).map(decodeURIComponent).join('/');
    if(!path||path===folder)continue;
    const bytes=text('getcontentlength'),at=Date.parse(text('getlastmodified')??''),id=text('fileid','http://owncloud.org/ns');
    entries.push({path,name:path.split('/').at(-1)!,folder:row.getElementsByTagNameNS('DAV:','collection').length>0,bytes:bytes?Number(bytes):null,at:Number.isFinite(at)?at:null,id:/^\d{1,15}$/.test(id??'')?id:null});
  }
  return entries.sort((a,b)=>Number(b.folder)-Number(a.folder)||a.name.localeCompare(b.name,'pt-PT'));
}
const size=(n:number|null)=>{if(n===null)return '';const i=n<1024?0:n<1024**2?1:n<1024**3?2:3;return (n/1024**i).toLocaleString('pt-PT',{maximumFractionDigits:i?1:0})+' '+['B','KiB','MiB','GiB'][i];};
const time=(ms:number|null)=>ms===null?'':new Date(ms).toLocaleString('pt-PT',{dateStyle:'short',timeStyle:'short'});
const IMAGE=/\.(png|jpe?g|gif|webp|avif)$/i,TEXT=/\.(txt|md|csv|log|json|ya?ml|ini|conf)$/i;
// Num telemóvel o browser pode não ter leitor de PDF. Aí fica só o botão de descarregar.
const PDF=/\.pdf$/i,readable=(name:string)=>IMAGE.test(name)||TEXT.test(name)||PDF.test(name)&&navigator.pdfViewerEnabled;
const url=(path:string,extra='')=>'/api/vault/ficheiro?path='+encodeURIComponent(path)+extra;

function Preview({file,close}:{file:Entry;close:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null);
  const [text,setText]=useState<string>();
  const [error,setError]=useState('');
  const image=IMAGE.test(file.name),pdf=PDF.test(file.name);
  useEffect(()=>{
    const d=dialog.current;
    d?.showModal();
    const controller=new AbortController();
    if(!image&&!pdf)fetch(url(file.path,'&ver=1'),{signal:controller.signal}).then(async r=>{if(r.ok)setText(await r.text());else setError((await r.json().catch(()=>null))?.error??'Não foi possível abrir.');})
      .catch(()=>{if(!controller.signal.aborted)setError('Não foi possível abrir.');});
    return ()=>{controller.abort();d?.close();};
  },[]);
  return <dialog ref={dialog} className="command fl-view" aria-label={file.name} onCancel={close}>
    <header><strong>{file.name}</strong><button type="button" onClick={close}>Fechar</button></header>
    {error?<p role="status">{error}</p>:image?<img src={url(file.path,'&ver=1')} alt={file.name} onError={()=>setError('Não foi possível mostrar. Pode ser grande demais.')}/>:pdf?<iframe src={url(file.path,'&ver=1')} title={file.name}/>:text===undefined?<p>A abrir…</p>:<pre>{text}</pre>}
  </dialog>;
}

type Tag={id:string;name:string};
function Tags({file,changed}:{file:Entry;changed:()=>void}){
  const [tags,set]=useState<Tag[]>();
  const [name,setName]=useState('');
  const [error,setError]=useState('');
  useEffect(()=>{const c=new AbortController();read<Tag[]>('/api/vault/etiquetas/'+file.id,c.signal).then(set).catch(e=>{if(!c.signal.aborted)setError(e.message);});return ()=>c.abort();},[]);
  async function send(body:object){
    setError('');
    try{
      const r=await fetch('/api/vault/etiquetas/'+file.id,{method:'POST',headers:{'Content-Type':'application/json','X-Aegis-Action':'vault'},body:JSON.stringify(body),signal:AbortSignal.timeout(10000)}),v=await r.json().catch(()=>null);
      if(!r.ok)return setError(v?.error??'Não foi possível guardar.');
      set(v);setName('');changed();
    }catch{setError('Não foi possível guardar.');}
  }
  return <div className="fl-tags">{tags?.map(t=><span key={t.id}>{t.name}<button type="button" aria-label={'Retirar '+t.name} onClick={()=>send({remove:t.id})}>×</button></span>)}
    {!tags&&!error&&<small>A consultar…</small>}
    <form onSubmit={e=>{e.preventDefault();if(name.trim())send({add:name});}}><input value={name} maxLength={40} placeholder="nova etiqueta" aria-label={'Nova etiqueta para '+file.name} onChange={e=>setName(e.target.value)}/><button>Juntar</button></form>
    {error&&<p role="status">{error}</p>}</div>;
}
function Folder({folder,done}:{folder:string;done:()=>void}){
  const [name,setName]=useState('');
  const [error,setError]=useState('');
  async function make(e:FormEvent){
    e.preventDefault();setError('');
    if(!name.trim())return;
    try{
      const r=await fetch('/api/vault/pasta',{method:'POST',headers:{'Content-Type':'application/json','X-Aegis-Action':'vault'},body:JSON.stringify({path:(folder?folder+'/':'')+name.trim()}),signal:AbortSignal.timeout(10000)});
      if(!r.ok)return setError((await r.json().catch(()=>null))?.error??'Não foi possível criar.');
      setName('');done();
    }catch{setError('Não foi possível criar.');}
  }
  return <form className="fl-tags" onSubmit={make}><input value={name} maxLength={120} placeholder="nova pasta" aria-label="Nome da nova pasta" onChange={e=>setName(e.target.value)}/><button>Criar pasta</button>{error&&<p role="status">{error}</p>}</form>;
}

function Row({file,open,view,where,tagged}:{tagged:()=>void;where:boolean;file:Entry;open:(path:string)=>void;view:(f:Entry)=>void}){
  const [label,setLabel]=useState(false);
  const [versions,setVersions]=useState<Version[]|string>();
  async function history(){
    if(versions)return setVersions(undefined);
    try{const list=await read<Version[]>('/api/vault/versoes/'+file.id,AbortSignal.timeout(10000));setVersions(list.length?list:'Sem versões anteriores.');}
    catch(error){setVersions((error as Error).message);}
  }
  if(file.folder)return <li><button type="button" onClick={()=>open(file.path)}>{file.name} →</button></li>;
  return <li><div className="fl-row"><span>{file.name}<small>{[where&&'/'+file.path.split('/').slice(0,-1).join('/'),size(file.bytes),time(file.at)].filter(Boolean).join(' · ')}</small></span>
    <span className="fl-actions">{readable(file.name)&&<button type="button" onClick={()=>view(file)} aria-label={'Ver '+file.name}>Ver</button>}
      <a href={url(file.path)} download aria-label={'Descarregar '+file.name}>Descarregar</a>
      {file.id&&<button type="button" aria-expanded={label} onClick={()=>setLabel(v=>!v)} aria-label={'Etiquetas de '+file.name}>Etiquetas</button>}
      {file.id&&<button type="button" aria-expanded={!!versions} onClick={history} aria-label={'Versões de '+file.name}>Versões</button>}</span></div>
    {label&&<Tags file={file} changed={tagged}/>}
    {typeof versions==='string'&&<p role="status">{versions}</p>}
    {Array.isArray(versions)&&<ul className="fl-versions">{versions.map(v=><li key={v.id}><a href={url(file.path,'&id='+file.id+'&versao='+v.id)} download>{time(v.at*1000)}</a> <small>{size(v.bytes)}</small></li>)}</ul>}
  </li>;
}

// O fetch não diz quanto já enviou. O XMLHttpRequest diz.
function send(file:File,path:string,progress:(share:number)=>void,signal:AbortSignal){
  return new Promise<void>((done,fail)=>{
    const x=new XMLHttpRequest();
    x.open('PUT',url(path));x.setRequestHeader('Content-Type','application/octet-stream');x.setRequestHeader('X-Aegis-Action','vault');
    x.upload.onprogress=e=>{if(e.lengthComputable)progress(e.loaded/e.total);};
    x.onload=()=>{if(x.status===201)return done();let text='';try{text=JSON.parse(x.responseText).error;}catch{}fail(new Error(text||'O envio falhou.'));};
    x.onerror=()=>fail(new Error('A ligação caiu a meio. Nada ficou guardado.'));x.onabort=()=>fail(new Error('Cancelado.'));
    signal.addEventListener('abort',()=>x.abort());
    x.send(file);
  });
}
type Job={name:string;state:string;share:number|null};
function Upload({folder,done}:{folder:string;done:()=>void}){
  const [jobs,setJobs]=useState<Job[]>([]);
  const [busy,setBusy]=useState<AbortController|null>(null);
  const input=useRef<HTMLInputElement>(null),live=useRef<AbortController|null>(null);
  // Sair da pasta a meio cancela o envio, em vez de o deixar a correr sem se ver.
  useEffect(()=>()=>live.current?.abort(),[]);
  async function start(files:File[]){
    if(!files.length||busy)return;
    const controller=new AbortController();
    live.current=controller;
    setBusy(controller);setJobs(files.map(f=>({name:f.name,state:'À espera',share:null})));
    const update=(i:number,change:Partial<Job>)=>setJobs(list=>list.map((j,k)=>k===i?{...j,...change}:j));
    // Um de cada vez: a pasta fica pela ordem escolhida e uma falha não trava os seguintes.
    for(const [i,f] of files.entries()){
      if(controller.signal.aborted){update(i,{state:'Cancelado.',share:null});continue;}
      update(i,{state:'A enviar',share:0});
      try{await send(f,(folder?folder+'/':'')+f.name,share=>update(i,{share}),controller.signal);update(i,{state:'Guardado',share:null});}
      catch(error){update(i,{state:(error as Error).message,share:null});}
    }
    setBusy(null);if(input.current)input.current.value='';done();
  }
  return <div className="fl-upload" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();start([...e.dataTransfer.files]);}}>
    <label className="action-link">Enviar para esta pasta<input ref={input} type="file" multiple disabled={!!busy} onChange={e=>start([...(e.target.files??[])])}/></label>
    {busy&&<button type="button" onClick={()=>busy.abort()}>Cancelar</button>}
    {!!jobs.length&&<ul role="status">{jobs.map((j,i)=><li key={i}>{j.name} · {j.state}{j.share!==null&&<> <progress max={1} value={j.share} aria-label={'Envio de '+j.name}/> {Math.round(100*j.share)}%</>}</li>)}</ul>}
  </div>;
}

export default function Files(){
  const [folder,setFolder]=useState('');
  const [query,setQuery]=useState('');
  const [search,setSearch]=useState<string|null>(null);
  const [entries,setEntries]=useState<Entry[]>();
  const [error,setError]=useState('');
  const [shown,show]=useState<Entry|null>(null);
  const [turn,again]=useState(0);
  const [tags,setTags]=useState<Tag[]>([]);
  const [tag,setTag]=useState<Tag|null>(null);
  const [marks,remark]=useState(0);
  useEffect(()=>{const c=new AbortController();read<Tag[]>('/api/vault/etiquetas',c.signal).then(setTags).catch(()=>{});return ()=>c.abort();},[marks]);
  useEffect(()=>{
    const controller=new AbortController();
    setEntries(undefined);setError('');
    read<{xml:string}>(tag?'/api/vault/etiqueta/'+tag.id:search===null?'/api/vault/ficheiros?path='+encodeURIComponent(folder):'/api/vault/pesquisa?q='+encodeURIComponent(search),controller.signal)
      .then(v=>setEntries(parse(v.xml,search===null&&!tag?folder:null))).catch(e=>{if(!controller.signal.aborted)setError(e.message);});
    return ()=>controller.abort();
  },[folder,search,turn,tag]);
  const open=(path:string)=>{setTag(null);setSearch(null);setQuery('');setFolder(path);};
  const find=(e:FormEvent)=>{e.preventDefault();setTag(null);setSearch(query.trim()||null);};
  return <section className="access-panel vault-files nexus">
    <h2>Ficheiros</h2>
    <form className="nx-tools" onSubmit={find}><label>Procurar pelo nome <input type="search" value={query} maxLength={100} onChange={e=>setQuery(e.target.value)}/></label><div><button>Procurar</button>
      {search!==null&&<button type="button" onClick={()=>open(folder)}>Voltar à pasta</button>}</div></form>
    {!!tags.length&&<div className="fl-tags" role="group" aria-label="Filtrar por etiqueta">{tags.map(t=><button type="button" key={t.id} aria-pressed={tag?.id===t.id} onClick={()=>{setSearch(null);setTag(tag?.id===t.id?null:t);}}>{t.name}</button>)}</div>}
    {tag?<p>Com a etiqueta “{tag.name}”</p>:search===null?<code>/{folder}</code>:<p>Resultados para “{search}”</p>}
    {search===null&&!tag&&folder&&<button type="button" onClick={()=>open(folder.split('/').slice(0,-1).join('/'))}>Subir um nível</button>}
    {search===null&&!tag&&!error&&<><Upload key={folder} folder={folder} done={()=>again(n=>n+1)}/><Folder key={'p'+folder} folder={folder} done={()=>again(n=>n+1)}/></>}
    {error&&<p role="status">{error}</p>}
    {!entries&&!error&&<p>A consultar…</p>}
    {entries&&(entries.length?<ul>{entries.map(f=><Row key={f.path} tagged={()=>remark(n=>n+1)} where={search!==null||!!tag} file={f} open={open} view={show}/>)}</ul>:<p>{search===null&&!tag?'Pasta vazia.':'Nada encontrado.'}</p>)}
    {entries?.length===50&&search!==null&&<p>Mostra só os primeiros 50. Escreve mais alguma coisa para reduzir.</p>}
    <small>Podes enviar ficheiros, criar pastas e etiquetar, nunca substituir, mover ou apagar. Para isso, abre o Nextcloud. Os ficheiros passam pelo dashboard sem lá ficarem guardados.</small>
    {shown&&<Preview key={shown.path} file={shown} close={()=>show(null)}/>}
  </section>;
}
