import Link from 'next/link';
import { redirect,notFound } from 'next/navigation';
import { apiFetch,ApiError } from '@/lib/api-client';
import { supportUuid,supportLabel } from '@/lib/support-workspace';
import type { SupportAppeal } from '@/lib/support-workspace';
const path='/platform/support/appeals';
async function decide(form:FormData){
 'use server';
 if(process.env.GOV_ENG_SUPPORT_WEB_ENABLED!=='true'||process.env.GOV_ENG_APPEALS_WEB_ENABLED!=='true')notFound();
 const id=form.get('caseId'),outcome=form.get('outcome');
 if(!supportUuid(id)||(outcome!=='upheld'&&outcome!=='review_required'))redirect(path);
 await apiFetch('/platform/support/cases/'+encodeURIComponent(id)+'/appeal/decision',{method:'POST',cache:'no-store',body:JSON.stringify({outcome,expectedRevision:0})});
 redirect(path);
}
export default async function AppealQueue(){
 if(process.env.GOV_ENG_SUPPORT_WEB_ENABLED!=='true'||process.env.GOV_ENG_APPEALS_WEB_ENABLED!=='true')notFound();
 let appeals:SupportAppeal[];
 try{appeals=await apiFetch<SupportAppeal[]>('/platform/support/appeals',{cache:'no-store'});}catch(err){if(err instanceof ApiError&&(err.status===403||err.status===404))return <p>Independent review is unavailable.</p>;throw err;}
 return <section className="space-y-4"><Link href="/platform/support">Support queue</Link><h1 className="text-2xl font-semibold">Independent appeal queue</h1><p>Only separately authorized reviewers receive eligible cases. Outcomes record review evidence only.</p>{appeals.length===0?<p>No eligible submitted appeals.</p>:appeals.map(a=><article key={a.id} className="rounded border p-4"><p>{supportLabel(a.reason)}</p><p className="break-all">{a.caseId}</p><form action={decide} className="flex gap-2"><input name="caseId" type="hidden" value={a.caseId}/><button className="rounded border p-2" type="submit" name="outcome" value="upheld">Uphold</button><button className="rounded border p-2" type="submit" name="outcome" value="review_required">Further review required</button></form></article>)}</section>;
}
