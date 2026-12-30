export function layout(input:{tail?:any[];lan?:any[];room?:string;services?:any[]}):any[];
export type Spot={key:string;group:string;x:number;y:number;size:number;device:number|null;side?:boolean;up?:boolean|null;label?:string};
export function serviceName(name:string):string;
export const canvas:{width:number;height:number};
export function place(input:{devices?:any[];services?:any[];tall?:boolean}):{size:{width:number;height:number};nodes:Spot[];links:[string,string,string][];hidden:number};
