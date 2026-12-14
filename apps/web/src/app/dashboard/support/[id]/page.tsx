import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { ApiError, apiFetch } from '@/lib/api-client';
import { getActiveBusiness } from '@/lib/business';
import { supportUuid,supportFormReason,supportLabel } from '@/lib/support-workspace';
import type { SupportCase,SupportEvent,SupportAppeal } from '@/lib/support-workspace';
import { AppealPanel } from '@/components/support/appeal-panel';
const base='/dashboard/support';
const endpoint='/business-support/cases/';
async function call<T>(id:string,suffix='',init:RequestInit={}){
  const business=await getActiveBusiness();if(!business)notFound();return apiFetch<T>(endpoint+encodeURIComponent(id)+suffix,{...init,cache:'no-store',businessId:business.id});
}
export default async function CaseHistory({params}:{params:Promise<{id:string}>}){
 const {id}=await params;
 if(process.env.GOV_ENG_SUPPORT_WEB_ENABLED!=='true'||!supportUuid(id))notFound();
 const ticket=await call<SupportCase>(id);
 const rows=await call<SupportEvent[]>(id,'/history');
 const enabled=process.env.GOV_ENG_APPEALS_WEB_ENABLED==='true'&&ticket.status==='resolved';
 let appeal:SupportAppeal|null=null;
 if(enabled){try{appeal=await call<SupportAppeal>(id,'/appeal');}catch(err){if(!(err instanceof ApiError&&err.status===404))throw err;}}
 async function submit(form:FormData){
   'use server';
   if(process.env.GOV_ENG_SUPPORT_WEB_ENABLED!=='true'||process.env.GOV_ENG_APPEALS_WEB_ENABLED!=='true'||!supportUuid(id))notFound();
   const reason=supportFormReason(form.get('reason'));if(!reason)redirect(base+'/'+id);
   await call(id,'/appeal',{method:'POST',body:JSON.stringify({reason})});
   redirect(base+'/'+id);
 }
 return <section className="space-y-3"><Link href={base}>Back to cases</Link><h1 className="text-xl font-semibold">Case history</h1><p>{supportLabel(ticket.category)} · {supportLabel(ticket.status)}</p>{rows.map(row=><article key={row.revision} className="border rounded p-3"><p>{supportLabel(row.to)}</p><time>{row.createdAt}</time></article>)}{enabled&&<AppealPanel appeal={appeal} action={submit}/>}</section>;
}
