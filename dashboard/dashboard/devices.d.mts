export const TYPES:Record<string,string>;
export type Confidence={level:'alta'|'media'|'baixa';yes:string[];no:string[]};
export type Routine={week:{day:string;share:number;hours:number}[];usual:(number|null)[];days:number;ready:boolean;unusual:string|null};
