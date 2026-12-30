import {Component,lazy,Suspense,type ComponentType,type ReactNode} from 'react';

// Depois de um deploy, uma página aberta pede ficheiros que já não existem. Recarrega uma vez, nunca em ciclo.
export function view<P extends object>(load:()=>Promise<{default:ComponentType<P>}>){
  return lazy(()=>load().then(m=>{try{sessionStorage.removeItem('aegis-reload');}catch{}return m;},error=>{
    let again=false;
    try{again=!sessionStorage.getItem('aegis-reload');sessionStorage.setItem('aegis-reload','1');}catch{}
    if(!again)throw error;
    location.reload();
    return new Promise<never>(()=>{});
  }));
}
class Boundary extends Component<{children:ReactNode},{failed:boolean}>{
  state={failed:false};
  static getDerivedStateFromError(){return {failed:true};}
  render(){
    return this.state.failed?<section className="access-view"><h1>Não foi possível abrir esta página</h1><p role="alert">As outras páginas continuam disponíveis.</p>
      <button type="button" className="command-trigger" onClick={()=>location.reload()}>Recarregar</button></section>:this.props.children;
  }
}
// A chave muda com a página: um erro numa não fica preso ao abrir outra.
export const Page=({name,children}:{name:string;children:ReactNode})=><Boundary key={name}><Suspense fallback={<p role="status" className="page-wait">A abrir…</p>}>{children}</Suspense></Boundary>;
