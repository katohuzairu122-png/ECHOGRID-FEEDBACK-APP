import Link from 'next/link';
import { redirect } from 'next/navigation';
import { customerApiFetch } from '@/lib/customer-api-client';
import { ApiError } from '@/lib/api-client';
type Case = {id:string;category:string;status:string;revision:number;traceId:string|null};
const path='/loyalty/dashboard/support';
const categories=[['technical_issue','Technical issue'],['loyalty_issue','Loyalty issue'],['business_conduct','Business conduct'],['account_help','Account help'],['other','Other']] as const;
async function submit(form:FormData) {
  'use server';
  if(process.env.GOV_ENG_SUPPORT_WEB_ENABLED!=='true') redirect(path);
  const category=String(form.get('category')??'');
  const businessId=String(form.get('businessId')??'').trim();
  const traceId=String(form.get('traceId')??'').trim();
  const requestId=String(form.get('requestId')??'');
  await customerApiFetch('/customer-support/cases',{method:'POST',body:JSON.stringify({requestId,category,...(businessId?{businessId}:{}),...(traceId?{traceId}:{})}),cache:'no-store'},path);
  redirect(path);
}
export default async function CustomerSupportPage(){
  if(process.env.GOV_ENG_SUPPORT_WEB_ENABLED!=='true') return <p>Online case reporting is not enabled. <Link href="/support">Contact support</Link>.</p>;
  let cases:Case[];
  try{cases=await customerApiFetch<Case[]>('/customer-support/cases',{cache:'no-store'},path);}catch(err){if(err instanceof ApiError && err.status===404)return <p>Online case reporting is unavailable. <Link href="/support">Contact support</Link>.</p>;throw err;}
  return <section className="space-y-5"><h1 className="text-2xl font-semibold">Support cases</h1>{process.env.GOV_OPS_CONFIDENTIAL_WEB_ENABLED==='true'&&<Link href="/loyalty/dashboard/support/complaints">Confidential governance complaint</Link>}<p>Report directly to Tentaship. Your cases are not visible to the reported business.</p><form action={submit} className="grid gap-3 rounded-lg border p-4"><input type="hidden" name="requestId" value={crypto.randomUUID()}/><label>Category <select name="category" required className="border rounded p-2">{categories.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label><label>Business ID (required for business conduct) <input name="businessId" maxLength={36} className="border rounded p-2"/></label><label>Optional error reference <input name="traceId" maxLength={36} className="border rounded p-2"/></label><button type="submit" className="rounded border p-2">Submit case</button></form><h2 className="font-semibold">Your cases</h2>{cases.length===0?<p>No cases yet.</p>:cases.map(c=><article key={c.id} className="rounded border p-3"><p>{c.category} · {c.status}</p><p className="break-all text-sm">{c.id}</p><Link href={path+'/'+c.id}>View history</Link></article>)}</section>;
}
