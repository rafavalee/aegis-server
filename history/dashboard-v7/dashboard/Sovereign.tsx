import { useEffect, useRef, useState } from 'react';

export const modules = [
  {id:'live', name:'Overview', detail:'Visão geral', icon:'M3 3h7v7H3zm11 0h7v7h-7zM3 14h7v7H3zm11 0h7v7h-7z'},
  {id:'vault', name:'Vault', detail:'Nextcloud · Cloud privada', icon:'M3 7h18v13H3zM6 7V4h12v3m-8 5h4'},
  {id:'pihole', name:'Shield', detail:'Pi-hole · Filtragem DNS', icon:'m12 3 8 3v6c0 4-5 8-8 9-3-1-8-5-8-9V6zM9 12l2 2 4-4'},
  {id:'link', name:'Link', detail:'Tailscale · Acesso privado', icon:'m9 9 3-3a4 4 0 0 1 6 6l-3 3m0 0-3 3a4 4 0 0 1-6-6l3-3m0 6 6-6'},
  {id:'core', name:'Core', detail:'Telemetria do ASUS e sondas', icon:'m12 2 9 5v10l-9 5-9-5V7zm-9 5 9 5 9-5m-9 5v10'},
  {id:'ensaios', name:'Ensaios', detail:'Incidentes e correlação', icon:'M5 3h14v18H5zm3 5h8m-8 4h8m-8 4h5'},
] as const;

export type View = typeof modules[number]['id'];
export type Theme = 'obsidian' | 'porcelain' | 'system';

export function Symbol({path}:{path:string}) {
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={path}/></svg>;
}

export function Command({open, close, navigate, changeTheme}:{open:boolean;close:()=>void;navigate:(view:View)=>void;changeTheme:()=>void}) {
  const [query, setQuery] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    if (open && element && !element.open) { setQuery(''); element.showModal(); }
    if (!open && element?.open) element.close();
  }, [open]);
  const actions = [...modules.map(item=>({name:item.name,detail:item.detail, run:()=>navigate(item.id)})),
    {name:'Alternar aparência',detail:'Obsidian / Porcelain',run:changeTheme}];
  const matches = actions.filter(item=>(item.name+' '+item.detail).toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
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
      <input autoFocus value={query} onChange={event=>setQuery(event.target.value)} placeholder="Pesquisar no Aegis" aria-label="Pesquisar comandos"/>
      <button type="button" onClick={close}>Fechar</button>
    </form>
    <div className="command-list">{matches.map(item=><button type="button" key={item.name} onClick={()=>invoke(item)}>
      <strong>{item.name}</strong><span>{item.detail}</span></button>)}
      {!matches.length && <p>Sem resultados.</p>}
    </div>
  </dialog>;
}

export function SovereignCore({status}:{status:string}) {
  return <svg className={'sovereign-object '+status} viewBox="0 0 500 360" aria-hidden="true">
    <defs>
      <linearGradient id="core-metal" x2="0.87" y2="1"><stop stopColor="#e3daf6"/><stop offset=".25" stopColor="#6a6379"/><stop offset=".56" stopColor="#262530"/><stop offset="1" stopColor="#100f16"/></linearGradient>
      <linearGradient id="core-face" x2="1" y2="1"><stop stopColor="#3c3948"/><stop offset="1" stopColor="#0c0d10"/></linearGradient>
      <radialGradient id="core-light"><stop stopColor="#b4a4d6" stopOpacity=".24"/><stop offset="1" stopColor="#b4a4d6" stopOpacity="0"/></radialGradient>
    </defs>
    <ellipse cx="258" cy="175" rx="198" ry="150" fill="url(#core-light)"/>
    <g fill="none" stroke="#b4a4d6" strokeWidth=".65" opacity=".38">
      <circle cx="250" cy="179" r="135"/><circle cx="250" cy="179" r="149" strokeDasharray="2 8"/>
      <path d="M44 179h412M250 20v320" strokeDasharray="2 6"/>
      <ellipse cx="250" cy="179" rx="190" ry="46" transform="rotate(21 250 179)"/>
    </g>
    <g className="core-body">
      <path d="m250 64 102 55v122l-102 55-102-55V119z" fill="url(#core-metal)" stroke="#b4a4d6" strokeWidth=".9"/>
      <path d="m250 76 90 49v108l-90 50-90-50V125z" fill="url(#core-face)" stroke="#807494"/>
      <path d="m250 76 90 49-90 54-90-54z" fill="#bbb0d0" fillOpacity=".13" stroke="#7d718c" strokeWidth=".6"/>
      <path d="m250 179 90-54v108l-90 50z" fill="#07070b" fillOpacity=".36"/>
      <path d="m200 218 50-82 50 82m-81-29h62" fill="none" stroke="#bcb1d7" strokeWidth="4" strokeLinejoin="round"/>
      <path d="m148 241 102 55 102-55" fill="none" stroke="currentColor" strokeWidth="1.2"/>
    </g>
    <g transform="rotate(-18 250 179)">
      <ellipse cx="250" cy="179" rx="197" ry="53" fill="none" stroke="#c7b7e3" strokeOpacity=".72"/>
      <g className="core-satellite"><circle cx="447" cy="179" r="3.5" fill="currentColor"/></g>
    </g>
  </svg>;
}
