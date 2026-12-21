import {randomUUID} from 'node:crypto';

// Assign an identity to each episode, not to the underlying rule.
export function track(previous,next,at){
  const before=new Map(previous.rows.filter(r=>r.uid).map(r=>[r.uid,r]));
  const rows=next.rows.map(row=>{
    if(!row.uid) return {...row,uid:randomUUID(),events:[{kind:'opened',at:row.first},
      ...(row.state==='active'?[]:[{kind:row.state,at:row.resolved??at}])],actions:[]};
    if(before.get(row.uid)?.state===row.state)return row;
    return {...row,events:[...row.events,{kind:row.state,at}].slice(-50)};
  });
  return {...next,rows};
}

export function amend(ledger,uid,command,at){
  const row=ledger.rows.find(r=>r.uid===uid);
  if(!row)return {status:404};
  if(!command || !Number.isInteger(command.revision) || !['ack','note','confirmed','falsePositive'].includes(command.kind))
    return {status:400};
  if(command.revision!==row.actions.length)return {status:409};
  const action={kind:command.kind,at};
  if(command.kind==='confirmed'||command.kind==='falsePositive'){
    const reviews=row.actions.filter(a=>a.kind==='confirmed'||a.kind==='falsePositive');
    if(row.state!=='resolved'||reviews.length>=6||reviews.at(-1)?.kind===command.kind)return {status:409};
  }else if(command.kind==='ack'){
    if(row.state==='resolved' || row.actions.some(a=>a.kind==='ack'))return {status:409};
  }else{
    if(typeof command.text!=='string' || !command.text.trim() || command.text.length>500 ||
       /[\u0000-\u0008\u000b-\u001f]/u.test(command.text))return {status:400};
    if(row.actions.filter(a=>a.kind==='note').length>=12)return {status:409};
    action.text=command.text.trim();
  }
  return {status:200,next:{...ledger,rows:ledger.rows.map(r=>r===row?
    {...r,actions:[...r.actions,action]}:r)}};
}
