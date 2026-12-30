import {useEffect,useRef,useState,type FormEvent} from 'react';

type Entry={name:string;path:string;folder:boolean;bytes:number|null;at:number|null;id:string|null};
type Version={id:string;at:number;bytes:number|null};
async function read<T>(url:string,signal:AbortSignal):Promise<T>{
  const response=await fetch(url,{signal}),result=await response.json();
  if(!response.ok)throw new Error(result.error||'Dados indisponíveis.');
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
const url=(path:string,extra='')=>'/api/vault/ficheiro?path='+encodeURIComponent(path)+extra;

function Preview({file,close}:{file:Entry;close:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null);
  const [text,setText]=useState<string>();
  const [error,setError]=useState('');
  const image=IMAGE.test(file.name);
  useEffect(()=>{
    const d=dialog.current;
    d?.showModal();
    const controller=new AbortController();
    if(!image)fetch(url(file.path,'&ver=1'),{signal:controller.signal}).then(async r=>{if(r.ok)setText(await r.text());else setError((await r.json()).error);})
      .catch(()=>{if(!controller.signal.aborted)setError('Não foi possível abrir.');});
    return ()=>{controller.abort();d?.close();};
  },[]);
  return <dialog ref={dialog} className="command fl-view" aria-label={file.name} onCancel={close}>
    <header><strong>{file.name}</strong><button type="button" onClick={close}>Fechar</button></header>
    {error?<p role="status">{error}</p>:image?<img src={url(file.path,'&ver=1')} alt={file.name} onError={()=>setError('Não foi possível mostrar. Pode ser grande demais.')}/>:text===undefined?<p>A abrir…</p>:<pre>{text}</pre>}
  </dialog>;
}

function Row({file,open,view}:{file:Entry;open:(path:string)=>void;view:(f:Entry)=>void}){
  const [versions,setVersions]=useState<Version[]|string>();
  async function history(){
    if(versions)return setVersions(undefined);
    try{const list=await read<Version[]>('/api/vault/versoes/'+file.id,AbortSignal.timeout(10000));setVersions(list.length?list:'Sem versões anteriores.');}
    catch(error){setVersions((error as Error).message);}
  }
  if(file.folder)return <li><button type="button" onClick={()=>open(file.path)}>{file.name} →</button></li>;
  return <li><div className="fl-row"><span>{file.name}<small>{[size(file.bytes),time(file.at)].filter(Boolean).join(' · ')}</small></span>
    <span className="fl-actions">{(IMAGE.test(file.name)||TEXT.test(file.name))&&<button type="button" onClick={()=>view(file)} aria-label={'Ver '+file.name}>Ver</button>}
      <a href={url(file.path)} download aria-label={'Descarregar '+file.name}>Descarregar</a>
      {file.id&&<button type="button" aria-expanded={!!versions} onClick={history} aria-label={'Versões de '+file.name}>Versões</button>}</span></div>
    {typeof versions==='string'&&<p role="status">{versions}</p>}
    {Array.isArray(versions)&&<ul className="fl-versions">{versions.map(v=><li key={v.id}><a href={url(file.path,'&id='+file.id+'&versao='+v.id)} download>{time(v.at*1000)}</a> <small>{size(v.bytes)}</small></li>)}</ul>}
  </li>;
}

export default function Files(){
  const [folder,setFolder]=useState('');
  const [query,setQuery]=useState('');
  const [search,setSearch]=useState<string|null>(null);
  const [entries,setEntries]=useState<Entry[]>();
  const [error,setError]=useState('');
  const [shown,show]=useState<Entry|null>(null);
  useEffect(()=>{
    const controller=new AbortController();
    setEntries(undefined);setError('');
    read<{xml:string}>(search===null?'/api/vault/ficheiros?path='+encodeURIComponent(folder):'/api/vault/pesquisa?q='+encodeURIComponent(search),controller.signal)
      .then(v=>setEntries(parse(v.xml,search===null?folder:null))).catch(e=>{if(!controller.signal.aborted)setError(e.message);});
    return ()=>controller.abort();
  },[folder,search]);
  const open=(path:string)=>{setSearch(null);setQuery('');setFolder(path);};
  const find=(e:FormEvent)=>{e.preventDefault();setSearch(query.trim()||null);};
  return <section className="access-panel vault-files nexus">
    <h2>Ficheiros</h2>
    <form className="nx-tools" onSubmit={find}><label>Procurar pelo nome <input type="search" value={query} maxLength={100} onChange={e=>setQuery(e.target.value)}/></label><div><button>Procurar</button>
      {search!==null&&<button type="button" onClick={()=>open(folder)}>Voltar à pasta</button>}</div></form>
    {search===null?<code>/{folder}</code>:<p>Resultados para “{search}”</p>}
    {search===null&&folder&&<button type="button" onClick={()=>open(folder.split('/').slice(0,-1).join('/'))}>Subir um nível</button>}
    {error&&<p role="status">{error}</p>}
    {!entries&&!error&&<p>A consultar…</p>}
    {entries&&(entries.length?<ul>{entries.map(f=><Row key={f.path} file={f} open={open} view={show}/>)}</ul>:<p>{search===null?'Pasta vazia.':'Nada encontrado.'}</p>)}
    {entries?.length===50&&search!==null&&<p>Mostra só os primeiros 50. Escreve mais alguma coisa para reduzir.</p>}
    <small>Só leitura: para enviar, mudar ou repor uma versão, abre o Nextcloud. Os ficheiros passam pelo dashboard sem lá ficarem guardados.</small>
    {shown&&<Preview key={shown.path} file={shown} close={()=>show(null)}/>}
  </section>;
}
