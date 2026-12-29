import type {Count,Device} from './nexus-view';
export function week(counts:Count[]):(number|null)[][];
export function days(counts:Count[]):{day:string;mean:number;peak:number;hours:number}[];
export function vendorTotals(devices:Device[]):[string,number][];
