import {calendar,monitors} from './overview.mjs';
import {createHash} from 'node:crypto';
import {audit,evaluateAccess} from './access.mjs';
import {publish,delivery} from './notify.mjs';
import {openSettings} from './settings.mjs';
import {openPortal} from './portal.mjs';
import {openCapacity} from './capacity.mjs';
import {openServices} from './services.mjs';
import {openTraffic} from './traffic.mjs';
import {nexus} from './nexus.mjs';
import {openInventory,networkFindings} from './inventory.mjs';
import {readAccounts} from './accounts.mjs';
import {openPeople} from './people.mjs';
import {openTrail} from './trail.mjs';
import {importConfig} from './config.mjs';
import {openDiary} from './diary.mjs';
import {openAutonomy,readRecoveries} from './autonomy.mjs';
import {evaluateEdge} from './edge.ts';
import {perimeter} from './perimeter.ts';
import {inventory} from './containers.ts';
import {track,amend} from './cases.mjs';
import {DatabaseSync} from 'node:sqlite';
import {initial,observe} from './incidents.ts';
import {assess} from './shield.ts';

// One writer per directory. The bounded ledger and both watermarks commit together.
export function openShield(file){
  const db=new DatabaseSync(file);
  try{
    db.exec(`PRAGMA busy_timeout=2000;
      CREATE TABLE IF NOT EXISTS shield_v1 (
        id INTEGER PRIMARY KEY CHECK(id=1), body TEXT NOT NULL CHECK(json_valid(body))
      ) STRICT;`);
    const get=db.prepare('SELECT body FROM shield_v1 WHERE id=1');
    const save=db.prepare('INSERT OR REPLACE INTO shield_v1 VALUES (1,?)');
    const raw=get.get()?.body;
    let ledger=raw ? JSON.parse(raw) : initial;
    if(!Array.isArray(ledger.rows) || !['dns','backup'].every(k=>Number.isFinite(ledger.latest?.[k])))
      throw Error('Invalid ledger');
    const log=audit(db);
    const recordDay=calendar(db);
    let network;
    try{network=nexus(db);}catch{console.error('Nexus: histórico indisponível.');}
    let catalogue;
    try{catalogue=openInventory(db);}catch{console.error('Nexus: inventário indisponível.');}
    let autonomy;
    try{autonomy=openAutonomy(db);}catch{console.error('Autonomy: armazenamento indisponível.');}
    let settings;
    try{settings=openSettings(db);}catch{console.error('Settings: preferências indisponíveis.');}
    let portal,capacity,services,traffic;
    try{portal=openPortal(db);capacity=openCapacity(db);services=openServices(db);traffic=openTraffic(db);}catch{console.error('Portal: preferências indisponíveis.');}
    let people,trail;
    try{people=openPeople(db);trail=openTrail(db);}catch{console.error('Contas: armazenamento indisponível.');}
    let diary;
    try{diary=openDiary(db);}catch{console.error('Intelligence: memória indisponível.');}
    let view=null;
    // Experimental: uma falha do Nexus nunca interrompe o Shield.
    const history=(access,now)=>{
      try{
        const r=access?.report;
        if(r?.tail)network?.observe(r.tail.peers,r.at);
        return network?.snapshot(now)??undefined;
      }catch{return undefined;}
    };
    return {
      audit:log.add,
      accounts:()=>readAccounts(db),
      diary:()=>diary??null,
      autonomy:()=>autonomy??null,
      settings:()=>settings??null,
      portal:()=>portal??null,
      capacity:()=>capacity??null,
      services:()=>services??null,
      traffic:()=>traffic??null,
      people:()=>people??null,
      trail:()=>trail??null,
      configure(value){return importConfig(this,value,db);},
      read:()=>view,
      discover(input,now){
        try{catalogue?.observe({...input,tail:view?.access?.tail?{at:view.access.at,peers:view.access.tail.peers}:null},now);}
        catch{console.error('Nexus: recolha não gravada.');}
      },
      classify(id,body,now){return catalogue?.classify(id,body,now)??503;},
      inventory(now){try{return catalogue?.snapshot(now)??null;}catch{return null;}},
      change(uid,command,at){
        if(!view)return 503;
        const {status,next}=amend(ledger,uid,command,at);
        if(next){
          save.run(JSON.stringify(next));
          ledger=next;
          view={...view,rows:next.rows};
        }
        return status;
      },
      record(input){
        const {blocking,measuredAt,backup,now}=input;
        const dnsTime=Date.parse(measuredAt??'')/1000;
        const issues=assess(dnsTime>=ledger.latest.dns?blocking:undefined,measuredAt,
          backup && backup.measured>=ledger.latest.backup?backup:null,now);
        const docker='containers' in input?inventory(input.containers,now,ledger.docker):undefined;
        const cf='cloud' in input?perimeter(input.cloud,now,ledger.latest.cf):undefined;
        const edge='edgeData' in input?evaluateEdge(input.edgeData,now,ledger.latest.edge):undefined;
        let access;
        if('accessData' in input){
          let web=null;
          try{web=log.snapshot(now,input.active);}catch{}
          access=evaluateAccess(input.accessData,web,now,ledger.accessAt);
          let map=null;
          try{map=catalogue?.snapshot(now);}catch{}
          const extra=networkFindings(map,now);
          access.findings.push(...extra.findings);
          access.uncertain.push(...extra.uncertain);
          issues.push(...access.findings);
        }
        if(edge)issues.push(...edge.findings);
        if(cf)issues.push(...cf.findings);
        const next=track(ledger,observe(ledger,{...input,docker,cf,edge,access}),now);
        if(access)next.accessAt=access.report.at||ledger.accessAt||0;
        if(docker){
          next.docker=docker.history;
          issues.push(...docker.findings);
          const priority={urgent:0,review:1,unknown:2};
          issues.sort((a,b)=>priority[a.level]-priority[b.level]);
        }
        const notifications=delivery();
        try{settings?.delivered(notifications);}catch{console.error('Settings: entrega não gravada.');}
        const checks=monitors(input,issues,docker,cf,edge,access,notifications);
        const body=JSON.stringify(next);
        const days=recordDay(now,ledger.rows,next.rows,checks,()=>{
          if(body!==JSON.stringify(ledger))save.run(body);
        });
        ledger=next;
        const names=[...(ledger.docker?.current?.items??[]),...(ledger.docker?.changes??[])].map(x=>x.name);
        const dockerRefs=Object.fromEntries([...new Set(names)].map(name=>[name,createHash('sha256').update(name).digest('hex').slice(0,8)]));
        view={checks,days,dockerRefs,access:access?.report,nexus:history(access,now),notifications,at:now,issues,rows:ledger.rows,edge:edge?.report,cloud:cf?.report,docker:ledger.docker};
        // Experimental: uma falha aqui nunca interrompe o Shield.
        try{diary?.record(ledger.rows,ledger.docker?.changes,now);}catch{console.error('Intelligence: episódio não gravado.');}
      },
      close:()=>db.close()
    };
  }catch(error){db.close();throw error;}
}

export function startShield({file,dns,backup,containers,cloud,edgeData,accessData,network,activeSessions,interval=30000,clock=()=>Date.now()/1000}){
  const store=openShield(file);
  if(accessData)store.audit("restart",clock());
  let timer,closed=false,failed=false;
  async function poll(){
    try{
      const [d,b]=await Promise.allSettled([Promise.resolve().then(dns),Promise.resolve().then(backup)]);
      if(closed)return;
      const value=d.status==='fulfilled'?d.value:null;
      let report=null;
      if(containers){try{report=containers();}catch{}}
      let perimeterReport=null;
      if(cloud){try{perimeterReport=cloud();}catch{}}
      let reportEdge=null;
      if(edgeData){try{reportEdge=edgeData();}catch{}}
      let access=null;
      if(accessData){try{access=accessData();}catch{}}
      store.record({...(accessData?{accessData:access,active:activeSessions?.()}:{}),...(edgeData?{edgeData:reportEdge}:{}),...(cloud?{cloud:perimeterReport}:{}),...(containers?{containers:report}:{}),now:clock(),blocking:value?.data?.blocking?.blocking,measuredAt:value?.measuredAt,
        backup:b.status==='fulfilled'?b.value:null});
      try{const p=store.settings();publish(store.read(),p?.read(),p?.current(clock()),{plans:store.autonomy()?.view(clock())?.current,recoveries:readRecoveries((process.env.AEGIS_SHIELD_DIR??'/shield')+'/recuperacoes.json')});}catch{console.error("Shield: publicação de alertas indisponível.");}
      failed=false;
      if(network){
        const found=await network().catch(()=>null);
        if(closed)return;
        if(found)store.discover(found,clock());
      }
    }catch{
      if(!failed) console.error('Shield: gravação indisponível.');
      failed=true;
    }finally{
      if(!closed)timer=setTimeout(poll,interval).unref();
    }
  }
  const ready=poll();
  return {ready,audit:(kind,who)=>store.audit(kind,clock(),who),change(uid,command){
    return this.read()?store.change(uid,command,clock()):503;
  },read(){
    const view=store.read();
    const age=clock()-(view?.at??0);
    return failed || age<0 || age>90 ? null:view;
  },inventory:()=>store.inventory(clock()),diary:()=>store.diary(),accounts:()=>store.accounts(),autonomy:()=>store.autonomy(),settings:()=>store.settings(),portal:()=>store.portal(),capacity:()=>store.capacity(),services:()=>store.services(),traffic:()=>store.traffic(),people:()=>store.people(),trail:()=>store.trail(),configure:value=>store.configure(value),classify:(id,body)=>store.classify(id,body,clock()),close(){closed=true;clearTimeout(timer);store.close();}};
}
