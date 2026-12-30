import { useEffect, useRef, useState } from 'react';
import { entries, find, type Entry } from './search.mjs';

export const modules = [
  {id:'live', name:'Overview', detail:'Visão geral', icon:'M3 3h7v7H3zm11 0h7v7h-7zM3 14h7v7H3zm11 0h7v7h-7z'},
  {id:'vault', name:'Vault', detail:'Nextcloud · Cloud privada', icon:'M3 7h18v13H3zM6 7V4h12v3m-8 5h4'},
  {id:'pihole', name:'Shield', detail:'Pi-hole · Filtragem DNS', icon:'m12 3 8 3v6c0 4-5 8-8 9-3-1-8-5-8-9V6zM9 12l2 2 4-4'},
  {id:'atmosphere', name:'Atmosphere', detail:'Quarto · Clima e luz', icon:'M3 8h10a3 3 0 1 0-3-3M2 12h17a2 2 0 1 0-2-2M4 16h10a3 3 0 1 1-3 3'},
  {id:'link', name:'Link', detail:'Tailscale · Acesso privado', icon:'m9 9 3-3a4 4 0 0 1 6 6l-3 3m0 0-3 3a4 4 0 0 1-6-6l3-3m0 6 6-6'},
  {id:'intel', name:'Intelligence', detail:'Anomalias e relatório', icon:'M4 19V5m0 14h16M7 15l4-5 3 3 5-7'},
  {id:'autonomy', name:'Autonomy', detail:'Regras e recuperações', icon:'M12 3v3m0 12v3M3 12h3m12 0h3M5.6 5.6l2.1 2.1m8.6 8.6 2.1 2.1m0-12.8-2.1 2.1M7.7 16.3l-2.1 2.1M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z'},
  {id:'core', name:'Core', detail:'Telemetria do ASUS e sondas', icon:'m12 2 9 5v10l-9 5-9-5V7zm-9 5 9 5 9-5m-9 5v10'},
  {id:'ensaios', name:'Ensaios', detail:'Incidentes e correlação', icon:'M5 3h14v18H5zm3 5h8m-8 4h8m-8 4h5'},
] as const;

export type View = typeof modules[number]['id'];
export type Theme = 'obsidian' | 'porcelain' | 'system';

export function Symbol({path}:{path:string}) {
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={path}/></svg>;
}

export function Command({allowed, open, close, navigate, changeTheme}:{allowed:View[];open:boolean;close:()=>void;navigate:(view:View)=>void;changeTheme:()=>void}) {
  const [query, setQuery] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  const [data, setData] = useState<Entry[]>([]);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const get = async (view:View, url:string) => {
      if (!allowed.includes(view)) return null;
      try { const r = await fetch(url, {signal:controller.signal}); return r.ok ? await r.json() : null; } catch { return null; }
    };
    Promise.all([get('link','/api/nexus/inventario'), get('pihole','/api/shield/incidents'), get('intel','/api/intelligence/relatorios')])
      .then(([inventory,shield,reports]) => { if (!controller.signal.aborted) setData(entries({inventory,shield,reports})); });
    return () => controller.abort();
  }, [open]);
  useEffect(() => {
    const element = dialog.current;
    if (open && element && !element.open) { setQuery(''); element.showModal(); }
    if (!open && element?.open) element.close();
  }, [open]);
  const actions = [...modules.filter(item=>allowed.includes(item.id)).map(item=>({key:item.id as string,name:item.name as string,detail:item.detail as string, run:()=>navigate(item.id)})),
    {key:'tema',name:'Alternar aparência',detail:'Obsidian / Porcelain',run:changeTheme}];
  const matches = [...actions.filter(item=>(item.name+' '+item.detail).toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())),
    ...find(data, query).map(e=>({key:e.key,name:e.name,detail:[e.kind,e.detail].filter(Boolean).join(' · '),run:()=>navigate(e.view)}))];
  const invoke = (action:typeof actions[number]) => { action.run(); close(); };
  return <dialog ref={dialog} className="command" aria-label="Comandos Aegis" onCancel={close}
    onKeyDown={event=>{
      if (!['ArrowDown','ArrowUp'].includes(event.key)) return;
      const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('.command-list button')];
      if (!buttons.length) return;
      event.preventDefault();
      const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
      buttons[index < 0 ? (event.key === 'ArrowDown' ? 0 : buttons.length-1) : (index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length].focus();
    }}>
    <form onSubmit={event=>{event.preventDefault();if(matches[0]) invoke(matches[0]);}}>
      <input autoFocus value={query} onChange={event=>setQuery(event.target.value)} placeholder="Página, equipamento, container ou incidente" aria-label="Pesquisar comandos"/>
      <button type="button" onClick={close}>Fechar</button>
    </form>
    <div className="command-list">{matches.map(item=><button type="button" key={item.key} onClick={()=>invoke(item)}>
      <strong>{item.name}</strong><span>{item.detail}</span></button>)}
      {!matches.length && <p>Sem resultados.</p>}
    </div>
  </dialog>;
}
