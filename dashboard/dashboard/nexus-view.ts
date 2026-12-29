export type State='confirmada'|'estimada'|'antiga'|'nunca'|'offline'|'sem_dados';
export type Trust='unknown'|'known'|'trusted'|'guest';
export type Device={id:number;kind:'fisico'|'tailnet'|'sensor';name:string|null;autoName:string|null;vendor:string|null;end:string|null;private:boolean;
  link:string|null;role:'servidor'|'router'|null;ips:string[];first:number;seen:number|null;state:State;isNew:boolean;samples:number;present:number|null;
  trust:Trust;revision:number;track:boolean;hours:[number,number][]|null;same:number|null;alert:boolean;also:Device[]};
export type Event={id:number;at:number;device:number;kind:'novo'|'presente'|'ausente'|'endereco'|'classificado';detail:string|null};
export type View={at:number|null;started:number;sources:{source:string;ok:number|null;fresh:boolean}[];
  coverage:{total:number;seen:number;at:number}|null;devices:Device[];events:Event[];counts:Count[]};
export type Count={hour:number;samples:number;total:number;peak:number;router:number};
export type Service={name:string;up:boolean|null};

export const states:Record<State,string>={confirmada:'Confirmada',estimada:'Estimada',antiga:'Sem prova recente',nunca:'Nunca observado',offline:'Offline',sem_dados:'Sem dados'};
export const trusts:Record<Trust,string>={trusted:'De confiança',known:'Conhecido',guest:'Convidado',unknown:'Por classificar'};
export const kinds={fisico:'Equipamentos da rede',sensor:'Sensores',tailnet:'Tailscale'} as const;
export const kindName={fisico:'Rede local',sensor:'MQTT',tailnet:'Tailscale'} as const;
export const order:State[]=['confirmada','estimada','antiga','offline','nunca','sem_dados'];
export const time=(s:number)=>new Date(s*1000).toLocaleString('pt-PT',{dateStyle:'short',timeStyle:'short'});
export const title=(d:Device)=>d.name??(d.role==='router'?'Router':d.role==='servidor'?'aegis-server':d.vendor??'Sem nome');
