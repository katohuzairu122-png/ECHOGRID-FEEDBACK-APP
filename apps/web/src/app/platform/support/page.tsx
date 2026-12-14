import Link from 'next/link';
import { apiFetch, ApiError } from '@/lib/api-client';
import { redirect } from 'next/navigation';
type Case={id:string;category:string;status:string;revision:number;traceId:string|null};
const path='/platform/support';
async function advance(form:FormData){
  'use server';
  if(process.env.GOV_ENG_SUPPORT_WEB_ENABLED!=='true')redirect(path);
  const id=String(form.get('id')??'');
  if(!/^[a-f0-9-]{36}$/i.test(id))redirect(path);
  await apiFetch('/platform/support/cases/'+encodeURIComponent(id)+'/transition',{method:'POST',cache:'no-store',body:JSON.stringify({next:String(form.get('next')??''),expectedRevision:Number(form.get('revision'))})});
  redirect(path);
}
export default async function PlatformSupport(){
  if(process.env.GOV_ENG_SUPPORT_WEB_ENABLED!=='true')return <p>Support case operations are not enabled.</p>;
  let cases:Case[];
  try{cases=await apiFetch<Case[]>('/platform/support/cases',{cache:'no-store'});}catch(err){if(err instanceof ApiError && (err.status===404||err.status===403))return <p>Support case operations are unavailable.</p>;throw err;}
  return <section className="space-y-4"><h1 className="text-2xl font-semibold">Platform support queue</h1>{process.env.GOV_ENG_APPEALS_WEB_ENABLED==='true'&&<Link href="/platform/support/appeals">Independent appeal queue</Link>}<p>Independent administrative triage. Reported trace references are unverified.</p>{cases.length===0?<p>No open cases.</p>:cases.map(c=><article key={c.id} className="border rounded p-4"><p>{c.category} · {c.status}</p><p className="break-all">{c.id}</p><p className="break-all">Reported trace: {c.traceId??'None'}</p><form action={advance} className="flex gap-2"><input type="hidden" name="id" value={c.id}/><input type="hidden" name="revision" value={c.revision}/>{(c.status==='open'?['triaged']:c.status==='triaged'?['escalated','resolved']:c.status==='escalated'?['resolved']:[]).map(next=><button key={next} type="submit" name="next" value={next} className="border rounded p-2">{next}</button>)}</form></article>)}</section>;
}
