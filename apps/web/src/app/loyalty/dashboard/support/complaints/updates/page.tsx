import Link from 'next/link';
import {notFound} from 'next/navigation';
import {getLocale} from 'next-intl/server';
import {customerApiFetch} from '@/lib/customer-api-client';
import {governanceCopy,governanceValue} from '@/i18n/governance-copy';
const base='/loyalty/dashboard/support/complaints';
type Update={complaintId:string;revision:number;action:string;status:string;outcome:string|null;createdAt:string};
export default async function ComplaintUpdates(){
 if(process.env.GOV_OPS_CONFIDENTIAL_WEB_ENABLED!=='true')notFound();
 const locale=await getLocale(),t=governanceCopy(locale);
 const rows=await customerApiFetch<Update[]>('/customer-complaints/updates',{cache:'no-store'},base);
 return <section className="space-y-3"><Link href={base}>{t('back')}</Link><h1 className="text-xl font-semibold">{t('updates')}</h1>{rows.length===0?<p>{t('empty')}</p>:rows.map(r=><article key={r.complaintId+':'+r.revision} className="rounded border p-3"><p>{governanceValue(locale,r.action)} · {governanceValue(locale,r.status)}{r.outcome?' · '+governanceValue(locale,r.outcome):''}</p><time>{new Intl.DateTimeFormat(locale,{dateStyle:'medium',timeStyle:'short'}).format(new Date(r.createdAt))}</time><p><Link href={base+'/'+r.complaintId}>{t('history')}</Link></p></article>)}</section>;
}
