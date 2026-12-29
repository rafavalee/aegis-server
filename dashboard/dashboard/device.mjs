import {readFileSync} from 'node:fs';
export function deviceRoutes(app,express,origin){
 const enabled=process.env.AEGIS_PORT==='8110'&&origin.endsWith(':8452')
 async function device(req,res){
  try{
   const opts={redirect:'error',signal:AbortSignal.timeout(3500)}
   if(req.method==='POST'){
    if(!enabled||req.headers.origin!==origin||!req.is('application/json'))return res.sendStatus(403)
    const key=readFileSync('/reports/.atmosphere-control','utf8').trim()
    if(!/^[a-f0-9]{64}$/.test(key))return res.sendStatus(503)
    Object.assign(opts,{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify(req.body)})
   }
   const r=await fetch('http://127.0.0.1:8123/device',opts)
   if(!enabled&&r.status===404)return res.json({values:[1,70,5,7,23,7,18,26,35,65,0,0,0,4095],version:0,enabled:false,display:null})
   if(!r.ok)return res.sendStatus([400,409].includes(r.status)?r.status:503)
   res.json({...await r.json(),enabled})
  }catch{res.sendStatus(503)}
 }
 app.get('/api/room-device',device)
 app.post('/api/room-device',express.json({limit:512}),device)
}
