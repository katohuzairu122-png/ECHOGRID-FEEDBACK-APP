import {notFound,redirect} from 'next/navigation';
import {getLocale} from 'next-intl/server';
import { customerApiFetch } from '@/lib/customer-api-client';
import {ApiError} from '@/lib/api-client';
import {supportUuid} from '@/lib/support-workspace';
import {ConfidentialReport,type Complaint} from '@/components/support/confidential-report';
const base='/loyalty/dashboard/support/complaints',endpoint='/customer-complaints';
async function submit(form:FormData){
 'use server';
 if(process.env.GOV_OPS_CONFIDENTIAL_WEB_ENABLED!=='true')notFound();
 const requestId=form.get('requestId'),targetUserId=form.get('targetUserId'),targetKind=form.get('targetKind'),reason=form.get('reason'),evidenceRef=String(form.get('evidenceRef')??'').trim();
 if(!supportUuid(requestId)||!supportUuid(targetUserId)||!['platform_admin','engineering'].some(v=>v===targetKind)||!['abuse_of_authority','conflict_of_interest','security_concern','other'].some(v=>v===reason)||(evidenceRef&&!supportUuid(evidenceRef)))redirect(base);
 await customerApiFetch(endpoint,{method:'POST',cache:'no-store',body:JSON.stringify({requestId,targetUserId,targetKind,reason,...(evidenceRef?{evidenceRef}:{})})},base);
 redirect(base);
}
export default async function ComplaintPage(){
 if(process.env.GOV_OPS_CONFIDENTIAL_WEB_ENABLED!=='true')notFound();
 let cases:Complaint[];
 try{cases=await customerApiFetch<Complaint[]>(endpoint,{cache:'no-store'},base);}catch(err){if(err instanceof ApiError&&(err.status===403||err.status===404))notFound();throw err;}
 return <ConfidentialReport cases={cases} base={base} locale={await getLocale()} submit={submit}/>;
}
