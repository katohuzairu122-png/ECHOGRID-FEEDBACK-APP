import {notFound} from 'next/navigation';
import {apiFetch,ApiError} from '@/lib/api-client';
export default async function TechnicalHandoffs(){
 if(process.env.GOV_OPS_CONFIDENTIAL_WEB_ENABLED!=='true')notFound();
 let rows:{caseId:string;reportedTraceId:string|null;traceVerified:false;revision:number}[];
 try{rows=await apiFetch('/independent-governance/incidents',{cache:'no-store'});}catch(err){if(err instanceof ApiError&&(err.status===403||err.status===404))notFound();throw err;}
 return <section className="space-y-4 p-4"><h1 className="text-2xl font-semibold">Technical incident handoffs</h1><p>Reported references are unverified. Use the independent engineering console to look up matching server evidence.</p>{rows.map(r=><article key={r.caseId} className="rounded border p-3"><p className="break-all">Case: {r.caseId}</p><p className="break-all">Reported trace: {r.reportedTraceId??'None'}</p></article>)}</section>;
}
