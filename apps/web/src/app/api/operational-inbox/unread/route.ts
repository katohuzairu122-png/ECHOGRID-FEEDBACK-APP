import { NextResponse } from 'next/server';
import { apiFetch,ApiError } from '@/lib/api-client';
import { resolveInbox } from '@/lib/operational-inbox';

export const dynamic='force-dynamic';
const headers={'Cache-Control':'private, no-store'};
export async function GET(request:Request) {
  try {
    const q=new URL(request.url).searchParams;
    const scope=q.get('scope')??'';
    const target=await resolveInbox(scope,q.get('businessId')??undefined);
    if (!target) return NextResponse.json(null,{status:403,headers});
    const data=await apiFetch<{unread:number}>(target.endpoint+'/unread-count',{...(target.businessId?{businessId:target.businessId}:{}),cache:'no-store'});
    if (!Number.isSafeInteger(data.unread)||data.unread<0) return NextResponse.json(null,{status:503,headers});
    return NextResponse.json({scope,businessId:target.businessId??null,unread:data.unread},{headers});
  } catch(error) {
    const status=error instanceof ApiError && [401,403].includes(error.status)?error.status:503;
    return NextResponse.json(null,{status,headers});
  }
}
