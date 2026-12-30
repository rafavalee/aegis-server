import {readFileSync,statSync} from 'node:fs';
import {join} from 'node:path';

const states = ['passed','failed','partial','error','interrupted','unknown','running'];
const num=(n,max)=>Number.isFinite(n)&&n>=0&&n<=max?n:null;
const status=s=>states.includes(s)?s:'unknown';
export function summary(data,now=Date.now()/1000){
  if(!num(data?.at,now+30)||!Array.isArray(data.runs))return null;
  const runs=data.runs.slice(0,30).map(r=>{
    if(!num(r?.at,data.at+1)||!Array.isArray(r.tests)||r.tests.length<2||r.tests.length>4)return null;
    const tests=r.tests.map(t=>({state:status(t?.state),seconds:num(t?.seconds,86400),age:num(t?.age,r.at)}));
    const seconds=num(r.seconds,86400);
    let state=status(r.state);
    if(state==='passed'&&(seconds===null||tests.some(t=>t.state!=='passed'||t.seconds===null||t.age===null)))state='unknown';
    if(state==='running'&&now-r.at>3600)state='unknown';
    return {at:r.at,state,seconds,tests};
  });
  const stale=now-data.at>420;
  return {at:data.at,stale,active:!stale&&typeof data.active==='boolean'?data.active:null,last:stale?'unknown':status(data.last),runs};
}
export function readDrills(dir){
  try{
    const path=join(dir,'drills.json');
    if(statSync(path).size>65536)return null;
    return summary(JSON.parse(readFileSync(path,'utf8')));
  }catch{return null;}
}
