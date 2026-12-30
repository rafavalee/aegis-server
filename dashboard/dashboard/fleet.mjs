// V18 · Outras máquinas. O servidor central recolhe por SSH e o dashboard só valida e mostra.
const nat=n=>Number.isSafeInteger(n)&&n>=0,num=(n,max)=>Number.isFinite(n)&&n>=0&&n<=max?n:null;
const text=(s,max)=>typeof s==='string'&&s.length<=max&&!/[\u0000-\u001f]/.test(s)?s:null;
const pair=(v,a,b)=>nat(v?.[a])&&nat(v?.[b])&&v[a]>0&&v[b]<=v[a]?{[a]:v[a],[b]:v[b]}:null;
export function readFleet(v,now){
  if(v?.schema!==1||!nat(v.at)||v.at>now+60||!Array.isArray(v.machines)||v.machines.length>20)throw Error('Relatório inválido');
  const stale=now-v.at>900;
  return {at:v.at,stale,machines:v.machines.flatMap(m=>{
    if(!/^[a-z][a-z0-9-]{0,30}$/.test(m?.name))return [];
    const d=m.data,name=m.name;
    // Um relógio trocado na outra máquina não pode fazer passar dados antigos por atuais.
    if(m.error||!d||!nat(d.at)||Math.abs(v.at-d.at)>300)return [{name,state:'unknown',error:text(m.error,80)??'O relógio da máquina está errado',data:null}];
    const data={cpu:num(d.cpu,100),memory:pair(d.memory,'total','used'),disk:pair(d.disk,'total','free'),temperature:num(d.temperature,130),uptime:nat(d.uptime)?d.uptime:null,
      threads:nat(d.threads)?d.threads:null,system:text(d.system,80),kernel:text(d.kernel,80),failed:nat(d.failed)?d.failed:null,reboot:d.reboot===true};
    const review=data.failed>0||data.reboot||data.disk&&data.disk.free/data.disk.total<0.1||data.memory&&data.memory.used/data.memory.total>0.95;
    return [{name,state:stale?'unknown':review?'review':'ok',error:null,data}];
  })};
}
