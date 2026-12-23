'use server';

import { revalidatePath } from 'next/cache';
import { currencyExponent } from '@echo-grid-feedback/shared-types';
import { getActiveBusiness } from '@/lib/business';
import { apiFetch, ApiError } from '@/lib/api-client';
import { customerApiFetch } from '@/lib/customer-api-client';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';
import { legalLocale } from '@/lib/legal/legal-acceptance-api';
import { CURRENT_JOIN_LOYALTY_CONSENT_VERSION, type JoinDisclosureDto } from '@echo-grid-feedback/shared-types';
import { CAMPAIGN_AUDIENCES, PUBLISHABLE_TEMPLATES, TEMPLATE_RULES, type CampaignAudience, type PublishableTemplate } from '@/lib/tcsa-types';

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

/** Only the three governed audiences can be chosen; anything else (including public, which the API refuses) falls back to the member audience. */
function audienceOf(form: FormData): CampaignAudience {
  const v = String(form.get('audience') ?? 'business');
  return (CAMPAIGN_AUDIENCES as readonly string[]).includes(v) ? (v as CampaignAudience) : 'business';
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
  if (template === 'product_promotion') return publishProduct(business, form);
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
        publicationId: crypto.randomUUID(), audience: audienceOf(form), ...(kinds.includes('survey') ? { surveyId } : {}),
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

/** Native product promotion (TCSA-06-R01): described in the campaign itself. The API derives the discount and the product rule; sales are confirmed at the counter (merchant-attested). */
async function publishProduct(business: { id: string; defaultCurrency: string }, form: FormData): Promise<TcsaPublishState> {
  const currency = business.defaultCurrency;
  const name = String(form.get('productName') ?? '').trim();
  const reference = String(form.get('productReference') ?? '').trim();
  const description = String(form.get('productDescription') ?? '').trim();
  const imageUrl = String(form.get('productImageUrl') ?? '').trim();
  const regularUnitMinor = await toMinorUnits(String(form.get('regularPrice') ?? ''), currency);
  const promoUnitMinor = await toMinorUnits(String(form.get('promoPrice') ?? ''), currency);
  const quantity = int(form, 'quantity', 1, 1_000_000);
  const maxPerCustomer = int(form, 'maxPerCustomer', 1, 10_000);
  const utc = (field: string) => { const v = String(form.get(field) ?? ''); return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v) ? Date.parse(`${v}:00Z`) : Number.NaN; };
  const starts = utc('starts');
  const ends = utc('ends');
  const surveyId = String(form.get('surveyId') ?? '');
  const referrals = String(form.get('referralCount') ?? '').trim() === '' ? 0 : int(form, 'referralCount', 0, 1000);
  if (!name || name.length > 120 || reference.length > 64 || description.length > 1000 || (imageUrl !== '' && !/^https:\/\/\S{1,480}$/.test(imageUrl))) return { error: 'invalid' };
  if (!regularUnitMinor || !promoUnitMinor || promoUnitMinor >= regularUnitMinor || !quantity || !maxPerCustomer || maxPerCustomer > quantity || referrals === null) return { error: 'invalid' };
  if (!Number.isFinite(starts) || !Number.isFinite(ends) || ends <= starts || (surveyId !== '' && !UUID.test(surveyId))) return { error: 'invalid' };
  const rules: { kind: string; count: number; surveyId?: string }[] = [{ kind: 'purchase', count: 1 }];
  if (surveyId) rules.push({ kind: 'survey', count: 1, surveyId });
  if (referrals > 0) rules.push({ kind: 'referral', count: referrals });
  try {
    const all = await apiFetch<{ id: string }[]>('/branches', { businessId: business.id, cache: 'no-store' });
    const chosen = form.getAll('branchIds').map(String).filter((id) => UUID.test(id));
    const branches = chosen.length > 0 ? all.filter((b) => chosen.includes(b.id)).map((b) => b.id) : all.map((b) => b.id);
    if (!branches.length) return { error: 'invalid' };
    await apiFetch('/tcsa/publications', {
      businessId: business.id, method: 'POST', cache: 'no-store',
      body: JSON.stringify({
        publicationId: crypto.randomUUID(), audience: audienceOf(form),
        campaign: { template: 'product_promotion', version: 1, terms: {
          product: { name, ...(reference ? { reference } : {}), ...(description ? { description } : {}), ...(imageUrl ? { imageUrl } : {}), regularUnitMinor, promoUnitMinor, maxPerCustomer },
          currency, rewardMinor: regularUnitMinor - promoUnitMinor, quantity, maxHeld: Math.min(maxPerCustomer, 100), starts, ends, branches, rules, minRedeemMinor: 0,
        } },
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


export type TcsaDiscoveryState = { ok?: true; error?: 'invalid' | 'unavailable' };
/** TCSA-09E: the customer's own discovery choices. Both default to off on the server; the browser sends two checkboxes and nothing else. */
export async function saveDiscoveryPreferencesAction(_prev: TcsaDiscoveryState, form: FormData): Promise<TcsaDiscoveryState> {
  const on = (name: string) => form.get(name) === 'on';
  try {
    await customerApiFetch('/customer-tcsa/discovery-preferences', {
      method: 'PUT', cache: 'no-store', body: JSON.stringify({ discoverCommunity: on('discoverCommunity'), discoverNetwork: on('discoverNetwork') }),
    }, '/loyalty/dashboard/offers');
    revalidatePath('/loyalty/dashboard/offers');
    return { ok: true };
  } catch (error) {
    rethrowControlFlow(error);
    return { error: 'unavailable' };
  }
}

export type TcsaJoinState = { ok?: true; disclosure?: Extract<JoinDisclosureDto, { active: true }> | null; error?: 'unavailable' | 'consent' | 'stale' };
/** TCSA-10: the programme disclosure for the business behind a discovered offer, read BEFORE the customer consents. `null` while the disclosure control is off. */
export async function offerJoinDisclosureAction(offerId: string): Promise<TcsaJoinState> {
  if (!UUID.test(offerId)) return { error: 'unavailable' };
  try {
    const d = await customerApiFetch<JoinDisclosureDto>(`/customer-tcsa/offers/${offerId}/join-disclosure?locale=${encodeURIComponent(await legalLocale())}`, { cache: 'no-store' }, '/loyalty/dashboard/offers');
    return { ok: true, disclosure: d.active ? d : null };
  } catch (error) {
    rethrowControlFlow(error);
    return { error: 'unavailable' };
  }
}
/**
 * TCSA-10: join the business behind a discovered offer. The literal consent is required here and again by the API; the customer comes from the session; the
 * offer's eligibility is the API's. It joins and nothing else: the customer claims from their own offers afterwards.
 */
export async function joinOfferAction(offerId: string, consentAccepted: boolean, disclosureDigest?: string): Promise<TcsaJoinState> {
  if (consentAccepted !== true) return { error: 'consent' };
  if (!UUID.test(offerId)) return { error: 'unavailable' };
  const digest = typeof disclosureDigest === 'string' && /^[0-9a-f]{64}$/.test(disclosureDigest) ? { disclosureDigest, locale: await legalLocale() } : {};
  try {
    await customerApiFetch(`/customer-tcsa/offers/${offerId}/join`, {
      method: 'POST', cache: 'no-store', body: JSON.stringify({ consentAccepted: true, consentVersion: CURRENT_JOIN_LOYALTY_CONSENT_VERSION, ...digest }),
    }, '/loyalty/dashboard/offers');
    revalidatePath('/loyalty/dashboard/offers'); revalidatePath('/loyalty/dashboard');
    return { ok: true };
  } catch (error) {
    rethrowControlFlow(error);
    if (error instanceof ApiError && (error.code === 'JOIN_DISCLOSURE_STALE' || error.code === 'JOIN_DISCLOSURE_REQUIRED')) return { error: 'stale' };
    return { error: 'unavailable' };
  }
}
