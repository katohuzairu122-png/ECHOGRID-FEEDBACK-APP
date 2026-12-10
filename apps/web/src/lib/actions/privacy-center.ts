'use server';

import { revalidatePath } from 'next/cache';
import { customerApiFetch } from '@/lib/customer-api-client';
import { ApiError } from '@/lib/api-error';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';
import { legalLocale } from '@/lib/legal/legal-acceptance-api';
import { PRIVACY_REQUEST_KINDS } from '@/lib/privacy-center';

/**
 * LEGAL-CENTER-01H server actions. Every one acts on the SESSION customer only (no customer id is ever accepted), sends the state the customer
 * was looking at as a precondition, and reports success only when the API confirmed it. Hidden fields are preconditions, never authority.
 */
export type PrivacyActionState = { ok?: 'saved' | 'hidden' | 'left' | 'withdrawn' | 'cancelled' | 'received'; ref?: string; error?: 'stale' | 'failed' | 'open' | 'invalid' };
const PATH = '/loyalty/dashboard/profile/privacy';
const uuid = /^[0-9a-f-]{36}$/i;
const only = (form: FormData, keys: string[]) => [...form.keys()].every((k) => keys.includes(k) || k.startsWith('$ACTION_')) && keys.every((k) => form.getAll(k).length === 1);

async function run(fn: () => Promise<PrivacyActionState>): Promise<PrivacyActionState> {
  try {
    const result = await fn();
    revalidatePath(PATH);
    return result;
  } catch (error) {
    rethrowControlFlow(error);
    if (error instanceof ApiError) {
      if (error.code === 'PREFERENCE_STALE') { revalidatePath(PATH); return { error: 'stale' }; }
      if (error.code === 'PRIVACY_REQUEST_OPEN') return { error: 'open' };
    }
    return { error: 'failed' };
  }
}

export async function setPlatformMarketingAction(_prev: PrivacyActionState, form: FormData): Promise<PrivacyActionState> {
  const desired = form.get('desired'); const expected = form.get('expected');
  if (!only(form, ['desired', 'expected']) || (desired !== 'granted' && desired !== 'withdrawn') || (expected !== 'none' && expected !== 'granted' && expected !== 'withdrawn')) return { error: 'invalid' };
  return run(async () => {
    await customerApiFetch('/privacy-center/preferences/platform-marketing', { method: 'PUT', body: JSON.stringify({ desired, expected }) }, PATH);
    return { ok: 'saved' };
  });
}

export async function withdrawDiscoverabilityAction(_prev: PrivacyActionState, form: FormData): Promise<PrivacyActionState> {
  if (!only(form, ['expected']) || form.get('expected') !== 'true') return { error: 'invalid' };
  return run(async () => {
    await customerApiFetch('/privacy-center/preferences/community-discoverability/withdraw', { method: 'POST', body: JSON.stringify({ expected: true }) }, PATH);
    return { ok: 'hidden' };
  });
}

/** Uses the existing consent revoke: withdrawing a loyalty permission ends that business membership (the page says so and asks to confirm). */
export async function withdrawLoyaltyAction(_prev: PrivacyActionState, form: FormData): Promise<PrivacyActionState> {
  const id = String(form.get('id') ?? '');
  if (!only(form, ['id', 'confirmed']) || !uuid.test(id) || form.get('confirmed') !== 'yes') return { error: 'invalid' };
  return run(async () => {
    await customerApiFetch(`/consents/${id}/revoke`, { method: 'POST' }, PATH);
    return { ok: 'left' };
  });
}

/** Withdrawal only (existing communications consent route; granting happens in the business context where the customer is a member). */
export async function withdrawBusinessMarketingAction(_prev: PrivacyActionState, form: FormData): Promise<PrivacyActionState> {
  const businessId = String(form.get('businessId') ?? ''); const channel = String(form.get('channel') ?? '');
  if (!only(form, ['businessId', 'channel']) || !uuid.test(businessId) || !['email', 'sms', 'whatsapp'].includes(channel)) return { error: 'invalid' };
  return run(async () => {
    await customerApiFetch('/customer-communications/consent/withdraw', { method: 'POST', body: JSON.stringify({ businessId, channel }) }, PATH);
    return { ok: 'withdrawn' };
  });
}

export async function fileRequestAction(_prev: PrivacyActionState, form: FormData): Promise<PrivacyActionState> {
  const kind = String(form.get('kind') ?? ''); const details = String(form.get('details') ?? '').trim();
  if (!only(form, ['kind', 'details']) || !(PRIVACY_REQUEST_KINDS as readonly string[]).includes(kind) || details.length > 2000) return { error: 'invalid' };
  const locale = await legalLocale();
  return run(async () => {
    const r = await customerApiFetch<{ ref: string }>('/privacy-center/requests', { method: 'POST', body: JSON.stringify({ kind, locale, ...(details ? { details } : {}) }) }, PATH);
    return { ok: 'received', ref: r.ref };
  });
}

export async function cancelRequestAction(_prev: PrivacyActionState, form: FormData): Promise<PrivacyActionState> {
  const ref = String(form.get('ref') ?? '');
  if (!only(form, ['ref']) || !/^PRV-[A-Z0-9]{12}$/.test(ref)) return { error: 'invalid' };
  return run(async () => {
    await customerApiFetch(`/privacy-center/requests/${ref}/cancel`, { method: 'POST' }, PATH);
    return { ok: 'cancelled' };
  });
}
