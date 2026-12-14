import Link from 'next/link';
import { redirect,notFound } from 'next/navigation';
import { apiFetch,ApiError } from '@/lib/api-client';
import { getActiveBusiness } from '@/lib/business';
import { supportUuid,supportLabel } from '@/lib/support-workspace';
import type { SupportCase } from '@/lib/support-workspace';
const base='/dashboard/support';
const categories=['technical_issue','loyalty_issue','account_help','other'] as const;
async function submit(form:FormData){
 'use server';
 if(process.env.GOV_ENG_SUPPORT_WEB_ENABLED!=='true')notFound();
 const business=await getActiveBusiness();if(!business)notFound();
 const category=form.get('category'),requestId=form.get('requestId'),traceId=String(form.get('traceId')??'').trim();
 // Bind the form to the tenant that rendered it; API still rechecks Owner permission.
 if(form.get('businessId')!==business.id||!categories.some(c=>c===category)||!supportUuid(requestId)||(traceId&&!supportUuid(traceId)))redirect(base);
 await apiFetch('/business-support/cases',{method:'POST',businessId:business.id,cache:'no-store',body:JSON.stringify({category,requestId,...(traceId?{traceId}:{})})});
 redirect(base);
}
export default async function BusinessSupport(){
 if(process.env.GOV_ENG_SUPPORT_WEB_ENABLED!=='true')notFound();
 const business=await getActiveBusiness();if(!business)notFound();
 let cases:SupportCase[];
 try{cases=await apiFetch<SupportCase[]>('/business-support/cases',{businessId:business.id,cache:'no-store'});}catch(err){if(err instanceof ApiError&&(err.status===403||err.status===404))return <p>Online business support is unavailable. <Link href="/support">Contact support</Link>.</p>;throw err;}
 return <section className="space-y-4"><h1 className="text-2xl font-semibold">Business support</h1>{process.env.GOV_OPS_CONFIDENTIAL_WEB_ENABLED==='true'&&<Link href="/governance-complaints">Confidential governance complaint</Link>}<p>{business.name}</p><form action={submit} className="grid gap-3 rounded border p-4"><input type="hidden" name="businessId" value={business.id}/><input type="hidden" name="requestId" value={crypto.randomUUID()}/><label>Category <select name="category" required className="rounded border p-2">{categories.map(c=><option key={c} value={c}>{supportLabel(c)}</option>)}</select></label><label>Optional error reference <input name="traceId" maxLength={36} className="rounded border p-2"/></label><button className="rounded border p-2" type="submit">Submit case</button></form><h2 className="font-semibold">Your cases</h2>{cases.length===0?<p>No cases yet.</p>:cases.map(c=><article key={c.id} className="rounded border p-3"><p>{supportLabel(c.category)} · {supportLabel(c.status)}</p><Link href={base+'/'+c.id}>View history</Link></article>)}</section>;
}
