'use server';

import { revalidatePath } from 'next/cache';
import { apiFetch } from '@/lib/api-client';
import { resolveInbox, type InboxKind } from '@/lib/operational-inbox';
const kinds = ['business_registered','verification_submitted','member_joined'];
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export type InboxActionState = { success?: boolean; failed?: boolean };

export async function updateInboxRead(scope:string,businessId:string|undefined,kind:InboxKind,sourceId:string,read:boolean,_previous:InboxActionState,_form:FormData):Promise<InboxActionState> {
  try {
    if (!UUID.test(sourceId) || !kinds.includes(kind) || typeof read!=='boolean') return { failed:true };
    const target=await resolveInbox(scope,businessId);
    if (!target || (scope==='business' && !businessId)) return { failed:true };
    const r=await apiFetch<{ read:boolean }>(target.endpoint+'/read',{ method:'PATCH', ...(target.businessId ? { businessId:target.businessId } : {}),body:JSON.stringify({kind,sourceId,read}) });
    if (r?.read!==read) return { failed:true };
    revalidatePath(target.page);
    return { success:true };
  } catch { return { failed:true }; }
}
export async function updateInboxPreference(scope:string,businessId:string|undefined,kind:InboxKind,enabled:boolean,_previous:InboxActionState,_form:FormData):Promise<InboxActionState> {
  try {
    if (!kinds.includes(kind) || typeof enabled!=='boolean') return { failed:true };
    const target=await resolveInbox(scope,businessId);
    if (!target || (scope==='business' && !businessId)) return { failed:true };
    const r=await apiFetch<{kind:InboxKind;enabled:boolean}>(target.endpoint+'/preferences',{ method:'PATCH', ...(target.businessId ? { businessId:target.businessId } : {}),body:JSON.stringify({kind,enabled}) });
    if (r?.kind!==kind || r.enabled!==enabled) return { failed:true };
    revalidatePath(target.page);
    return { success:true };
  } catch { return { failed:true }; }
}
