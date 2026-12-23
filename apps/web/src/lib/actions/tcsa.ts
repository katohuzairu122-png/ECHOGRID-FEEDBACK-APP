'use server';

import { revalidatePath } from 'next/cache';
import { currencyExponent } from '@echo-grid-feedback/shared-types';
import { getActiveBusiness } from '@/lib/business';
import { apiFetch, ApiError } from '@/lib/api-client';
import { customerApiFetch } from '@/lib/customer-api-client';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';
import { PUBLISHABLE_TEMPLATES, TEMPLATE_RULES, type PublishableTemplate } from '@/lib/tcsa-types';

export type TcsaPublishState = { ok?: true; error?: 'invalid' | 'forbidden' | 'entitlement' | 'unavailable' | 'noBusiness' };
export type TcsaCustomerState = { ok?: true; error?: 'unavailable' | 'unavailableNow' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DECIMAL = /^\d{1,12}(\.\d{1,6})?$/;

/** Exact decimal to minor units; refuses digits finer than the currency allows (never rounds a merchant's money). */
export async function toMinorUnits(value: string, currency: string): Promise<number | null> {
  const v = value.trim();
  if (!DECIMAL.test(v)) return null;
  const exp = currencyExponent(currency);
  const [whole = '0', frac = ''] = v.split('.');
  if (frac.length > exp) return null;
  const minor = Number(whole + frac.padEnd(exp, '0'));
  return Number.isSafeInteger(minor) && minor > 0 ? minor : null;
}

function int(form: FormData, name: string, min: number, max: number): number | null {
  const raw = String(form.get(name) ?? '').trim();
  if (!/^\d{1,9}$/.test(raw)) return null;
  const n = Number(raw);
  return n >= min && n <= max ? n : null;
}

/**
 * Publish a member-audience campaign. The browser sends plain form fields only: the business, funding (always the merchant) and the publication id are fixed
 * on the server/API, entitlement, quota and tenant checks are the API's, and a failure is reported with its reason class, never silently dropped.
 */
export async function publishCampaignAction(_prev: TcsaPublishState, form: FormData): Promise<TcsaPublishState> {
  const business = await getActiveBusiness();
  if (!business) return { error: 'noBusiness' };
  const template = String(form.get('template') ?? '') as PublishableTemplate;
  if (!(PUBLISHABLE_TEMPLATES as readonly string[]).includes(template)) return { error: 'invalid' };
  const currency = business.defaultCurrency;
  const rewardMinor = await toMinorUnits(String(form.get('reward') ?? ''), currency);
  const minSpend = String(form.get('minSpend') ?? '').trim();
  const minSpendMinor = minSpend === '' ? 0 : await toMinorUnits(minSpend, currency);
  const minRedeem = String(form.get('minRedeem') ?? '').trim();
  const minRedeemMinor = minRedeem === '' ? 0 : await toMinorUnits(minRedeem, currency);
  const quantity = int(form, 'quantity', 1, 1_000_000);
  const maxHeld = int(form, 'maxHeld', 1, 100);
  const utc = (name: string) => { const v = String(form.get(name) ?? ''); return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v) ? Date.parse(`${v}:00Z`) : Number.NaN; };
  const starts = utc('starts');
  const ends = utc('ends');
  const surveyId = String(form.get('surveyId') ?? '');
  const kinds = TEMPLATE_RULES[template];
  if (!rewardMinor || minSpendMinor === null || minRedeemMinor === null || !quantity || !maxHeld || !Number.isFinite(starts) || !Number.isFinite(ends) || ends <= starts) return { error: 'invalid' };
  if (kinds.includes('survey') && !UUID.test(surveyId)) return { error: 'invalid' };
  const rules = [];
  for (const kind of kinds) {
    const count = int(form, `count_${kind}`, 1, 1000);
    if (!count) return { error: 'invalid' };
    rules.push({ kind, count, ...(kind === 'survey' ? { surveyId } : {}), ...(kind === 'purchase' && minSpendMinor > 0 ? { minMinor: minSpendMinor } : {}) });
  }
  try {
    const branches = await apiFetch<{ id: string }[]>('/branches', { businessId: business.id, cache: 'no-store' });
    if (!branches.length) return { error: 'invalid' };
    await apiFetch('/tcsa/publications', {
      businessId: business.id, method: 'POST', cache: 'no-store',
      body: JSON.stringify({
        publicationId: crypto.randomUUID(), audience: 'business', ...(kinds.includes('survey') ? { surveyId } : {}),
        campaign: { template, version: 1, terms: { currency, rewardMinor, quantity, maxHeld, starts, ends, branches: branches.map((b) => b.id), rules, minRedeemMinor } },
      }),
    });
    revalidatePath('/dashboard/surveys/campaigns');
    return { ok: true };
  } catch (error) {
    console.warn(JSON.stringify({ event: 'tcsa_publish_failed', status: error instanceof ApiError ? error.status : null, code: error instanceof ApiError ? (error.code ?? null) : null }));
    if (error instanceof ApiError) {
      if (error.code === 'ENTITLEMENT_REQUIRED') return { error: 'entitlement' };
      if (error.status === 401 || error.status === 403) return { error: 'forbidden' };
      if (error.status === 400 || error.status === 422) return { error: 'invalid' };
    }
    return { error: 'unavailable' };
  }
}

async function customerCall(path: string): Promise<TcsaCustomerState> {
  try {
    await customerApiFetch(path, { method: 'POST', cache: 'no-store' }, '/loyalty/dashboard/offers');
    revalidatePath('/loyalty/dashboard/offers');
    return { ok: true };
  } catch (error) {
    rethrowControlFlow(error);
    if (error instanceof ApiError && (error.status === 409 || error.status === 422)) return { error: 'unavailableNow' };
    return { error: 'unavailable' };
  }
}

/** Customer claim / activate. Only a UUID is accepted: the customer comes from the session and every eligibility rule is the API's. */
export async function claimOfferAction(_prev: TcsaCustomerState, form: FormData): Promise<TcsaCustomerState> {
  const id = String(form.get('id') ?? '');
  return UUID.test(id) ? customerCall(`/customer-tcsa/publications/${id}/claim`) : { error: 'unavailable' };
}
export async function activateTicketAction(_prev: TcsaCustomerState, form: FormData): Promise<TcsaCustomerState> {
  const id = String(form.get('id') ?? '');
  return UUID.test(id) ? customerCall(`/customer-tcsa/tickets/${id}/activate`) : { error: 'unavailable' };
}
