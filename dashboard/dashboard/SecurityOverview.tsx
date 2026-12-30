import {useState} from 'react';
import type {Item} from './containers';
import type {Snapshot} from './ShieldPanel';
import './security-overview.css';
export type Day={day:number;opened:number;closed:number;urgent:number;peak:number;slots:number;gaps:number};
export type Check={name:string;key:string;at:number|null;ok:boolean};
const date=(v:number)=>new Date(v*1000).toLocaleDateString('pt-PT',{timeZone:'UTC',day:'2-digit',month:'2-digit'});
const clock=(v:number)=>new Date(v*1000).toISOString().slice(11,19);
const rules:[string,(x:Item)=>boolean,string][]=[
  ['Modo privilegiado',x=>x.privileged,'Confirmar se o serviço precisa de acesso privilegiado.'],
  ['Socket Docker',x=>x.socket,'Confirmar se a montagem é necessária para administração.'],
  ['Utilizador root explícito',x=>x.user==='root','Rever a possibilidade de usar um utilizador dedicado.'],
  ['Utilizador por omissão',x=>x.user==='default','Verificar o utilizador efetivo no processo da aplicação.'],
  ['Rede do servidor',x=>x.network==='host','Rever os endereços de escuta e as portas necessárias.'],
  ['Raiz com escrita',x=>!x.readonly,'Identificar diretórios que exigem escrita antes de testar uma raiz só de leitura.'],
  ['Sem reinício automático',x=>x.restart==='no','Confirmar se é um serviço temporário.']
];
function Trends({at,days}:{at:number;days:Day[]}){
  const [size,resize]=useState(7);
  const [ago,select]=useState(0);
  const today=Math.floor(at/86400)*86400;
  const dates=Array.from({length:size},(_,i)=>today-(size-i-1)*86400);
  const view=dates.map(t=>days.find(d=>d.day===t));
  const curr=view[size-ago-1];
  const max=Math.max(1,...view.map(d=>d?Math.max(d.opened,d.closed):0));
  return <section>
    <div className="so-head"><h2 className="so-title">Histórico de incidentes</h2><div>{[7,30].map(k=><button key={k} aria-pressed={size===k} onClick={()=>{resize(k);select(0);}}>{k} dias</button>)}</div></div>
    <small><i/> Abertos &nbsp; <i className="so-mint"/> Encerrados · {view.filter(Boolean).length}/{size} dias com leituras</small>
    <div className="so-chart">{view.map((d,i)=><button key={dates[i]} aria-label={date(dates[i])+' UTC'} aria-pressed={i===size-ago-1}
      onFocus={()=>select(size-i-1)} onPointerEnter={()=>select(size-i-1)} onClick={()=>select(size-i-1)}>
      {d?<svg viewBox="0 0 24 108" preserveAspectRatio="none" aria-hidden="true">
        <rect x="2" width="9" y={105-d.opened*99/max} height={2+d.opened*99/max} fill="var(--data-1)"/>
        <rect x="13" width="9" y={105-d.closed*99/max} height={2+d.closed*99/max} fill="var(--data-2)"/>
      </svg>:<span>·</span>}</button>)}</div>
    <div className="so-head"><small>{date(dates[0])}</small><small>Hoje · UTC</small></div>
    <p aria-live="polite"><b>{date(today-ago*86400)}</b> · {curr?
      curr.opened+' abertos · '+curr.closed+' encerrados · '+curr.urgent+' urgentes · pico de '+curr.peak+' ativos':'Sem observações'}</p>
    <small>{curr&&<>{curr.slots}/288 intervalos de cinco minutos observados · {curr.gaps} com dados parciais. </>}Os pontos indicam dias sem dados. O dia atual está em curso.</small>
  </section>;
}
export default function SecurityOverview({data,failed,open}:{data:Snapshot;failed:boolean;open:()=>void}){
  const {at,checks,days,issues,rows,notifications:n}=data;
  const active=rows.filter(r=>r.state==='active');
  const pending=rows.filter(r=>r.state==='uncertain').length;
  const urgent=active.filter(r=>r.level==='urgent').length;
  const good=checks.filter(c=>c.ok).length;
  const valid=!failed&&checks.find(c=>c.key==='docker')?.ok;
  const items=valid?data.docker?.current?.items:null;
  const relay=checks.find(c=>c.key==='relay')?.ok;
  const notice=failed?'Ligação interrompida':urgent?'Prioridade alta':active.length||pending?'Revisão pendente':good<checks.length?'Cobertura parcial':'Sem incidentes ativos';
  return <div className="so">
    <div className="so-head"><div><span className="eyebrow">Segurança · {date(at)} · {clock(at)} UTC</span>
      <h2><span role="status">{notice}</span></h2></div><button onClick={open}>Consultar incidentes →</button></div>
    <div className="shield-stats"><span>Ativos<b>{active.length}</b></span><span>Prioridade alta<b>{urgent}</b></span>
      <span>Por confirmar<b>{pending}</b></span><span>Leituras válidas<b>{failed?'—':good+'/'+checks.length}</b></span></div>
    {issues.map(i=><div key={i.id} data-level={i.level}><strong>{{urgent:'Alta',review:'Revisão',unknown:'Indefinida'}[i.level]}</strong><span>{i.title}<small>{i.action}</small></span></div>)}
    <div className="so-grid"><Trends at={at} days={days}/>
      <section><h3>Estado da recolha</h3>
        <div className="so-checks">{checks.map(c=><div key={c.key}><span>{c.name}</span>
          <b className={!failed&&c.ok?'so-green':'so-amber'}>{failed?'—':c.ok?'✓ '+clock(c.at!):'Rever'}</b></div>)}</div>
        <small>Hora UTC da última leitura válida. Uma leitura válida pode comunicar uma falha.</small>
      </section>
    </div>
    <div className="so-grid"><section><h3>Auditoria Docker</h3>
      {!items?<p>Sem inventário recente.</p>:<><small>{items.length} containers · Configuração declarada. Cada linha é um ponto de revisão.</small>
        {rules.map(([name,filter,hint])=>{
          const hits=items.filter(filter);
          return <details key={name}><summary>{name}<b>{hits.length}</b></summary>
            <small>{hits.length?hint:'Nenhuma correspondência.'}</small>
            {hits.map(x=><small key={x.name}>{x.name}</small>)}</details>;
        })}</>}
      </section><section><h3>Telegram · Produção</h3>
      <p>{failed?'Sem ligação':relay?'Central ativa':n?.state==='failed'?'Erro de envio':n?.state==='off'?'Desligado':'Sem confirmação recente'}</p>
      <small>{n?.count??'—'} mensagens automáticas confirmadas{n?.last?' · Última a '+date(n.last)+' '+clock(n.last)+' UTC':''}</small>
      <p>Resumo diário</p><small>{n?.daily===undefined?'A aguardar a central V11.9':n.daily?'A partir das 08:00 UTC · dia anterior':'Desativado'}{n?.digest?' · Último envio '+date(n.digest):''}</small>
      <details><summary>Critérios de notificação</summary><small>Recolha incompleta durante 3 minutos. Entradas e saídas de previews com menos de 3 minutos ficam apenas no inventário. As alterações de configuração continuam a ser comunicadas.</small></details>
      <button onClick={()=>{
        const url=URL.createObjectURL(new Blob([JSON.stringify({at,days,checks},null,2)],{type:'application/json'}));
        const a=document.createElement('a');a.href=url;a.download='AEGIS-Shield-30d.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
      }}>Exportar métricas JSON ↓</button></section>
    </div>
  </div>;
}
