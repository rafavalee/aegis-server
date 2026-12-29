const periods = new Map([['24h',60],['7d',900],['90d',86400]]);
export async function atmosphere(req,res, get=fetch){
  const period=req.params.period;
  if(!periods.has(period))return res.sendStatus(404);
  const read=async path=>{
    const r=await get('http://127.0.0.1:8123/'+path,{redirect:'error',signal:AbortSignal.timeout(4500)});
    if(!r.ok)throw Error();
    return r.json();
  };
  try{
    const [status,h]=await Promise.all([read('status'),read('history/'+period)]);
    if(!['waiting','online','sensor_error','offline','collector_offline'].includes(status.state) ||
      h.interval!==periods.get(period)||!Array.isArray(h.rows)||h.rows.length>1441)throw Error();
    const rows=h.rows.map(({minuteUTC,t,h,lightPct,total,valid})=>{
      if(![minuteUTC,lightPct,total,valid].every(Number.isFinite) || (valid && ![t,h].every(Number.isFinite)))throw Error();
      return {minuteUTC,t,h,lightPct,total,valid};
    });
    res.json({status,interval:h.interval,rows,now:Math.floor(Date.now()/1000)});
  }catch{res.status(503).json({error:'Atmosphere indisponível'});}
}
