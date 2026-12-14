import {notFound,redirect} from 'next/navigation';
import Link from 'next/link';
import {getLocale} from 'next-intl/server';
import {governanceCopy,governanceValue} from '@/i18n/governance-copy';
import {apiFetch,ApiError} from '@/lib/api-client';
import {supportUuid} from '@/lib/support-workspace';
type Case={id:string;targetKind:string;targetUserId:string;reason:string;status:string;revision:number;assignedTo:string|null;reportedEvidenceRef:string|null;canAssign:boolean;canReview:boolean};
const base='/independent-governance';
async function assign(form:FormData){
 'use server';if(process.env.GOV_OPS_CONFIDENTIAL_WEB_ENABLED!=='true')notFound();
 const id=form.get('id'),assignee=form.get('assignee'),expectedRevision=Number(form.get('revision'));
 if(!supportUuid(id)||!supportUuid(assignee)||!Number.isSafeInteger(expectedRevision))redirect(base);
 await apiFetch('/independent-governance/assign',{method:'POST',cache:'no-store',body:JSON.stringify({id,assignee,expectedRevision})});redirect(base);
}
async function advance(form:FormData){
 'use server';if(process.env.GOV_OPS_CONFIDENTIAL_WEB_ENABLED!=='true')notFound();
 const id=form.get('id'),next=form.get('next'),expectedRevision=Number(form.get('revision')),outcome=form.get('outcome');
 if(!supportUuid(id)||!Number.isSafeInteger(expectedRevision)||(next!=='investigating'&&next!=='resolved')||(next==='resolved'&&!['substantiated','not_substantiated','further_review'].some(v=>v===outcome)))redirect(base);
 await apiFetch('/independent-governance/advance',{method:'POST',cache:'no-store',body:JSON.stringify({id,next,expectedRevision,...(next==='resolved'?{outcome}:{})})});redirect(base);
}
export default async function IndependentGovernance(){
 if(process.env.GOV_OPS_CONFIDENTIAL_WEB_ENABLED!=='true')notFound();
 let cases:Case[];
 try{cases=await apiFetch<Case[]>('/independent-governance/complaints',{cache:'no-store'});}catch(err){if(err instanceof ApiError&&(err.status===403||err.status===404))notFound();throw err;}
 const locale=await getLocale(),t=governanceCopy(locale);
 return <section className="mx-auto max-w-4xl space-y-4 p-4"><h1 className="text-2xl font-semibold">{t('review')}</h1><p>Only explicitly granted reviewers may access eligible complaints. Outcomes are findings, not automatic sanctions.</p>{cases.length===0?<p>{t('empty')}</p>:cases.map(c=><article key={c.id} className="space-y-3 rounded border p-4"><p>{governanceValue(locale,c.targetKind)} · {governanceValue(locale,c.reason)} · {governanceValue(locale,c.status)}</p><p className="break-all">{t('staffRef')} {c.targetUserId}</p><p className="break-all">Unverified evidence: {c.reportedEvidenceRef??'None'}</p>{c.canAssign&&<form action={assign} className="grid gap-2"><input type="hidden" name="id" value={c.id}/><input type="hidden" name="revision" value={c.revision}/><label>Independent reviewer reference <input name="assignee" required maxLength={36} className="rounded border p-2"/></label><button type="submit" className="rounded border p-2">{c.assignedTo?t('reassigned'):t('assign')}</button></form>}{c.canReview&&process.env.GOV_OPS_TEXT_EVIDENCE_WEB_ENABLED==='true'&&<Link href={base+'/'+c.id+'/evidence'}>{t('evidence')}</Link>}{c.canReview&&<form action={advance} className="grid gap-2"><input type="hidden" name="id" value={c.id}/><input type="hidden" name="revision" value={c.revision}/>{c.status==='assigned'?<button type="submit" name="next" value="investigating" className="rounded border p-2">{t('begin')}</button>:<><div className="grid gap-1"><label htmlFor={'governance-finding-'+c.id}>{t('finding')}</label><select id={'governance-finding-'+c.id} name="outcome" required>{['substantiated','not_substantiated','further_review'].map(v=><option key={v} value={v}>{governanceValue(locale,v)}</option>)}</select></div><button name="next" value="resolved" type="submit" className="rounded border p-2">{t('record')}</button></>}</form>}</article>)}</section>;
}
