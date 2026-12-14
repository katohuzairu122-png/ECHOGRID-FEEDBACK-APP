import Link from 'next/link';
import {notFound} from 'next/navigation';
import { customerApiFetch } from '@/lib/customer-api-client';
import {supportUuid,supportLabel} from '@/lib/support-workspace';
const base='/loyalty/dashboard/support/complaints';
export default async function ComplaintHistory({params}:{params:Promise<{id:string}>}){
 const {id}=await params;if(process.env.GOV_OPS_CONFIDENTIAL_WEB_ENABLED!=='true'||!supportUuid(id))notFound();
 const rows=await customerApiFetch<{revision:number;action:string;status:string;outcome:string|null;createdAt:string}[]>('/customer-complaints/'+encodeURIComponent(id)+'/history',{cache:'no-store'},base);
 return <section className="space-y-3"><Link href={base}>Back to complaints</Link><h1 className="text-xl font-semibold">Complaint updates</h1>{rows.map(r=><article key={r.revision} className="rounded border p-3"><p>{supportLabel(r.action)} · {supportLabel(r.status)}{r.outcome?' · '+supportLabel(r.outcome):''}</p><time>{r.createdAt}</time></article>)}</section>;
}
