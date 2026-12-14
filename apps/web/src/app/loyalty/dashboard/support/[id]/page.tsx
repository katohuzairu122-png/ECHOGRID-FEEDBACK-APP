import Link from 'next/link';
import { notFound } from 'next/navigation';
import { customerApiFetch } from '@/lib/customer-api-client';
export default async function CaseHistory({params}:{params:Promise<{id:string}>}){
  const {id}=await params;
  if(process.env.GOV_ENG_SUPPORT_WEB_ENABLED!=='true'||!(/^[a-f0-9-]{36}$/i.test(id)))notFound();
  const rows=await customerApiFetch<{revision:number;from:string|null;to:string;createdAt:string}[]>('/customer-support/cases/'+encodeURIComponent(id)+'/history',{cache:'no-store'},'/loyalty/dashboard/support');
  return <section className="space-y-3"><Link href="/loyalty/dashboard/support">Back to cases</Link><h1 className="text-xl font-semibold">Case history</h1>{rows.map(row=><article key={row.revision} className="border rounded p-3"><p>{row.to}</p><time>{row.createdAt}</time></article>)}</section>;
}
