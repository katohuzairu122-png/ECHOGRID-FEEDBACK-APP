import Link from 'next/link';
import {notFound,redirect} from 'next/navigation';
import {getLocale} from 'next-intl/server';
import {customerApiFetch} from '@/lib/customer-api-client';
import {ApiError} from '@/lib/api-client';
import {supportUuid} from '@/lib/support-workspace';
import {governanceCopy,governanceValue} from '@/i18n/governance-copy';
const base='/loyalty/dashboard/support/complaints',endpoint='/customer-complaints';
type Evidence={text:string;size:number;checksum:string};
async function attach(form:FormData){
 'use server';if(process.env.GOV_OPS_CONFIDENTIAL_WEB_ENABLED!=='true'||process.env.GOV_OPS_TEXT_EVIDENCE_WEB_ENABLED!=='true')notFound();
 const id=form.get('id'),file=form.get('attachment');if(!supportUuid(id))notFound();
 if(!(file instanceof File)||!file.size||file.size>16384||file.type!=='text/plain')redirect(base+'/'+id+'?attachment=invalid');
 await customerApiFetch(endpoint+'/'+encodeURIComponent(id)+'/evidence',{method:'POST',headers:{'Content-Type':'text/plain'},body:await file.arrayBuffer(),cache:'no-store'},base);
 redirect(base+'/'+id);
}
export default async function ComplaintHistory({params,searchParams}:{params:Promise<{id:string}>;searchParams:Promise<{attachment?:string}>}){
 const {id}=await params;if(process.env.GOV_OPS_CONFIDENTIAL_WEB_ENABLED!=='true'||!supportUuid(id))notFound();
 const locale=await getLocale(),t=governanceCopy(locale),query=await searchParams;
 const rows=await customerApiFetch<{revision:number;action:string;status:string;outcome:string|null;createdAt:string}[]>(endpoint+'/'+encodeURIComponent(id)+'/history',{cache:'no-store'},base);
 const evidenceEnabled=process.env.GOV_OPS_TEXT_EVIDENCE_WEB_ENABLED==='true';let evidence:Evidence|null=null;
 if(evidenceEnabled){try{evidence=await customerApiFetch<Evidence>(endpoint+'/'+encodeURIComponent(id)+'/evidence',{cache:'no-store'},base);}catch(err){if(!(err instanceof ApiError&&err.status===404))throw err;}}
 return <section className="space-y-3"><Link href={base}>{t('back')}</Link><h1 className="text-xl font-semibold">{t('updates')}</h1>{rows.map(r=><article key={r.revision} className="rounded border p-3"><p>{governanceValue(locale,r.action)} · {governanceValue(locale,r.status)}{r.outcome?' · '+governanceValue(locale,r.outcome):''}</p><time>{new Intl.DateTimeFormat(locale,{dateStyle:'medium',timeStyle:'short'}).format(new Date(r.createdAt))}</time></article>)}{evidenceEnabled&&<section className="space-y-2 rounded border p-4"><h2 className="font-semibold">{t('evidence')}</h2>{evidence?<><p>{evidence.size} bytes · SHA-256</p><code className="break-all">{evidence.checksum}</code><pre className="whitespace-pre-wrap break-words">{evidence.text}</pre></>:rows.at(-1)?.status!=='resolved'?<form action={attach} className="grid gap-3"><input type="hidden" name="id" value={id}/><label>{t('attach')} (.txt, 16 KiB) <input type="file" name="attachment" accept="text/plain,.txt" required/></label>{query.attachment==='invalid'&&<p role="alert">Only a UTF-8 text file of at most 16 KiB is accepted.</p>}<button className="rounded border p-2" type="submit">{t('attach')}</button></form>:null}</section>}</section>;
}
