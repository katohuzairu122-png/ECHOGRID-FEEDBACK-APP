import Link from 'next/link';
import {notFound} from 'next/navigation';
import {getLocale} from 'next-intl/server';
import {apiFetch,ApiError} from '@/lib/api-client';
import {supportUuid} from '@/lib/support-workspace';
import {governanceCopy} from '@/i18n/governance-copy';
export default async function ReviewEvidence({params}:{params:Promise<{id:string}>}){
 const {id}=await params;if(process.env.GOV_OPS_CONFIDENTIAL_WEB_ENABLED!=='true'||process.env.GOV_OPS_TEXT_EVIDENCE_WEB_ENABLED!=='true'||!supportUuid(id))notFound();
 const t=governanceCopy(await getLocale());let evidence:{text:string;size:number;checksum:string};
 try{evidence=await apiFetch('/independent-governance/complaints/'+encodeURIComponent(id)+'/evidence',{cache:'no-store'});}catch(err){if(err instanceof ApiError&&(err.status===403||err.status===404))notFound();throw err;}
 return <section className="mx-auto max-w-4xl space-y-3 p-4"><Link href="/independent-governance">{t('review')}</Link><h1 className="text-xl font-semibold">{t('evidence')}</h1><p>{evidence.size} bytes · SHA-256</p><code className="break-all">{evidence.checksum}</code><pre className="whitespace-pre-wrap break-words">{evidence.text}</pre></section>;
}
