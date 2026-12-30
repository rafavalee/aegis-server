export type Entry={view:'link'|'pihole'|'intel';kind:string;name:string;detail:string;key:string};
export function entries(v:{inventory?:unknown;shield?:unknown;reports?:unknown}):Entry[];
export function find(list:Entry[],query:string,max?:number):Entry[];
