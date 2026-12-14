export const supportUuid=(value:unknown):value is string=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
export const appealReasons=['decision_error','missing_evidence','conflict_of_interest'] as const;
export const supportLabel=(value:string)=>value.replaceAll('_',' ');
export type SupportCase={id:string;category:string;status:string;revision:number;traceId:string|null};
export type SupportEvent={revision:number;from:string|null;to:string;createdAt:string};
export type SupportAppeal={id:string;caseId:string;reason:string;status:string;revision:number};
export function supportFormReason(value:unknown){return typeof value==='string'&&appealReasons.some(reason=>reason===value)?value:null;}
