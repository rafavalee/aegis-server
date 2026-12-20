import {assess, type Backup, type Finding} from './shield.ts';

import type {History} from './containers.ts';
type Source = 'dns' | 'backup' | 'docker';
type Episode = Finding & {
  source:Source; first:number; last:number; count:number;
  state:'active'|'uncertain'|'resolved'; resolved?:number; note?:string;
};
export type Ledger = { docker?:History; rows:Episode[]; latest:Record<Source,number> };
export const initial:Ledger={rows:[],latest:{dns:0,backup:0,docker:0}};
export type Reading={docker?:{stamp:number;findings:Finding[]};blocking?:string; measuredAt?:string; backup:Backup|null; now:number};

// Keep only rule metadata. Neither snapshots nor raw error text enter the ledger.
export function observe(previous:Ledger,reading:Reading):Ledger {
  const {blocking,measuredAt,backup,now}=reading;
  const findings=assess(blocking,measuredAt,backup,now);
  findings.push(...(reading.docker?.findings??[]));
  let rows=previous.rows.slice();
  const latest={...previous.latest};
  for(const source of ['dns','backup','docker'] as const){
    if(source==='docker'&&!reading.docker)continue;
    const stamp=source==='docker'?reading.docker?.stamp:source==='dns'?Date.parse(measuredAt??'')/1000:backup?.measured;
    const current=findings.filter(f=>f.id.startsWith(source+'.'));
    const missing=current.some(f=>f.id===source+'.unknown');
    if(missing || !stamp || stamp<latest[source]){
      rows=rows.map(row=>row.source===source && row.state==='active'?
        {...row,state:'uncertain' as const}:row);
      continue;
    }
    const ids=new Set(current.map(f=>f.id));
    rows=rows.map(row=>{
      if(row.source!==source || row.state==='resolved')return row;
      if(ids.has(row.id))return {...row,state:'active' as const,last:stamp,
        count:row.count+Number(stamp>row.last)};
      if(stamp<=row.last || (row.id==='backup.failed' && ids.has('backup.result')))
        return {...row,state:'uncertain' as const};
      if(source==='docker' && !reading.docker?.stamp)return {...row,state:'uncertain' as const};
      return {...row,state:'resolved' as const,resolved:stamp,
        note:source==='docker'?'Condição ausente no inventário de containers ativos.':row.id==='backup.result'?'Resultado da execução recebido.':'Leitura posterior sem este aviso.'};
    });
    for(const f of current){
      if(!rows.some(row=>row.id===f.id && row.state!=='resolved'))
        rows.push({...f,source,first:stamp,last:stamp,count:1,state:'active'});
    }
    latest[source]=stamp;
  }
  const rank={urgent:0,review:1,unknown:2};
  const open=rows.filter(r=>r.state!=='resolved').sort((a,b)=>rank[a.level]-rank[b.level]||b.last-a.last);
  const closed=rows.filter(r=>r.state==='resolved').sort((a,b)=>b.resolved!-a.resolved!).slice(0,20);
  return {rows:[...open,...closed],latest};
}
