import {useState} from 'react';
import {ruleName} from './diagnose.mjs';

type Sequence={steps:{at:number;layer:string;text:string}[];layers:string[];first:string|null};
export type Diagnosis={sequence?:Sequence;maintenance?:string|null;at:number;open:boolean;titles:string[];unexplained:string[];repeated:{a:string;b:string;hits:number;total:number}[];
  hypotheses:{cause:string;strength:'forte'|'possivel'|'fraca';explains:string[];yes:string[];no:string[];steps:string[];note:string|null}[]};
const strengths={forte:'Provável',possivel:'Possível',fraca:'Pouco provável'};
const time=(s:number)=>new Date(s*1000).toLocaleString('pt-PT',{dateStyle:'short',timeStyle:'short'});

export default function Diagnoses({list,ready}:{list:Diagnosis[];ready:boolean}){
  const [copied,setCopied]=useState('');
  async function copy(step:string){
    try{await navigator.clipboard.writeText(step);setCopied(step);}catch{setCopied('');}
  }
  return <div className="access-panel nexus">
    <h2>Diagnóstico assistido</h2>
    {!list.length&&<p>{ready?'Sem incidentes nos últimos 7 dias.':'O Shield não devolveu incidentes.'}</p>}
    {list.map((d,i)=>{
      const likely=d.hypotheses.filter(h=>h.strength!=='fraca');
      return <details key={d.at+'-'+i} className="dx" open={d.open||i===0}>
        <summary><strong>{likely.length?likely[0].cause+(likely.length>1?' e mais '+(likely.length-1):''):'Causa por identificar'}<small>{d.maintenance!=null&&'Durante manutenção planeada'+(d.maintenance&&' ('+d.maintenance+')')+' · '}{d.titles.join(' + ')}</small></strong>
          <span className={d.open?'iq-warn':''}>{d.open?'Em aberto':'Encerrado'}</span><time>{time(d.at)}</time></summary>
        {d.hypotheses.map(h=><section key={h.cause} className={'dx-cause dx-'+h.strength}>
          <h3>{h.cause} <small>{strengths[h.strength]}</small></h3>
          <ul>{h.yes.map(x=><li key={x}>{x}</li>)}{h.no.map(x=><li key={x} className="dx-no"><strong>Contra:</strong> {x}</li>)}</ul>
          {h.note&&<p>{h.note}</p>}
          {!!h.steps.length&&<details><summary>Como verificar</summary>{h.steps.map(s=><div className="dx-step" key={s}><code>{s}</code>
            <button type="button" onClick={()=>copy(s)}>{copied===s?'Copiado':'Copiar'}</button></div>)}</details>}
        </section>)}
        {d.sequence&&d.sequence.steps.length>1&&<details><summary>O que aconteceu, por ordem</summary>
          <p>Primeiro sinal: {d.sequence.first}.{d.sequence.layers.length>1&&' Passou por: '+d.sequence.layers.join(', ')+'.'}</p>
          <ol className="dx-steps">{d.sequence.steps.map((s,j)=><li key={j}><time>{new Date(s.at*1000).toLocaleTimeString('pt-PT')}</time> <strong>{s.layer}</strong> {s.text}</li>)}</ol></details>}
        {!!d.unexplained.length&&<p><strong>Por explicar:</strong> {d.unexplained.join(', ')}</p>}
        {d.repeated.map(p=><p key={p.a+p.b}>Já se repetiu: {ruleName(p.a)} e depois {ruleName(p.b)}, {p.hits} de {p.total} vezes.</p>)}
      </details>;
    })}
    <small>São hipóteses. Provável: duas ou mais provas a favor e nenhuma contra. Os comandos só consultam, não alteram nada.</small>
  </div>;
}
