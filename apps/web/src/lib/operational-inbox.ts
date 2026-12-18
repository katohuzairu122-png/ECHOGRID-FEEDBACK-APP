import 'server-only';
import { apiFetch } from './api-client';
import { getActiveBusinessQuiet } from './business';

export type InboxKind = 'business_registered' | 'verification_submitted' | 'member_joined' | 'report_submitted' | 'incident_reported' | 'appeal_submitted';
export type InboxItem = { kind: InboxKind; sourceId: string; businessId: string | null; name: string | null; occurredAt: string; read: boolean; accountId: string | null };
export type InboxData = { items: InboxItem[]; unread: number; more: boolean; preferences: { kind: InboxKind; enabled: boolean }[] };
export const platformInboxPath = '/platform/notifications';
export const businessInboxPath = '/dashboard/notifications/inbox';
export async function resolveInbox(scope: string, expectedBusiness?: string) {
  if (scope==='platform' && !expectedBusiness) return { endpoint:'/platform/operational-inbox', page:platformInboxPath, businessId:undefined };
  if (scope!=='business') return null;
  const business=await getActiveBusinessQuiet();
  if (!business || (expectedBusiness!==undefined && business.id!==expectedBusiness)) return null;
  return { endpoint:'/operational-inbox', page:businessInboxPath, businessId:business.id };
}
export async function loadOperationalInbox(scope: string, unreadOnly: boolean, offset: number, expectedBusiness?: string) {
  const target=await resolveInbox(scope,expectedBusiness);
  if (!target) return null;
  return apiFetch<InboxData>(target.endpoint+'?unread='+unreadOnly+'&limit=25&offset='+offset,
    { ...(target.businessId ? { businessId:target.businessId } : {}), cache:'no-store' });
}
