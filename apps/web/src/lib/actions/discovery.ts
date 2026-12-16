'use server';

import { revalidatePath } from 'next/cache';
import { apiFetch, ApiError } from '@/lib/api-client';
import { customerApiFetch } from '@/lib/customer-api-client';
import { getActiveBusiness } from '@/lib/business';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';

export type DiscoveryFormState = { ok?: 'saved' | 'cleared' | 'opted_in' | 'withdrawn'; error?: 'invalid' | 'unavailable' | 'acknowledge' | 'not_eligible' };
const CUSTOMER_PAGE = '/loyalty/dashboard/discover';
const BUSINESS_PAGE = '/dashboard/discovery';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Saves the customer's voluntary location and interests. Only the listed fields are read from the form; the customer comes from the session. */
export async function savePreferencesAction(_previous: DiscoveryFormState, form: FormData): Promise<DiscoveryFormState> {
  const country = String(form.get('countryCode') ?? '').trim().toUpperCase();
  const city = String(form.get('city') ?? '').trim();
  const region = String(form.get('region') ?? '').trim();
  const interests = form.getAll('interest').map(String);
  if ((country && !/^[A-Z]{2}$/.test(country)) || city.length > 80 || region.length > 80 || interests.length > 12 || !interests.every((i) => UUID.test(i)) || ((city || region) && !country)) return { error: 'invalid' };
  try {
    await customerApiFetch('/customer-discovery/preferences', {
      method: 'PUT',
      body: JSON.stringify({ countryCode: country || null, city: city || null, region: region || null, interestCategoryIds: interests }),
    }, CUSTOMER_PAGE);
    revalidatePath(CUSTOMER_PAGE);
    return { ok: 'saved' };
  } catch (error) {
    rethrowControlFlow(error);
    return { error: error instanceof ApiError && error.status === 400 ? 'invalid' : 'unavailable' };
  }
}

/** Removes the location, the interests and the exposure history in one step. */
export async function clearPreferencesAction(): Promise<DiscoveryFormState> {
  try {
    await customerApiFetch('/customer-discovery/preferences', { method: 'DELETE' }, CUSTOMER_PAGE);
    revalidatePath(CUSTOMER_PAGE);
    return { ok: 'cleared' };
  } catch (error) { rethrowControlFlow(error); return { error: 'unavailable' }; }
}

/** Fire-and-forget evidence that the customer opened a suggested profile. Silent on failure: it must never block opening the link. */
export async function recordDiscoveryOpenAction(exposureId: string): Promise<void> {
  if (!UUID.test(exposureId)) return;
  try { await customerApiFetch(`/customer-discovery/exposures/${exposureId}/open`, { method: 'POST' }, CUSTOMER_PAGE); } catch (error) { rethrowControlFlow(error); }
}

/** Business consent. Opting in needs the explicit acknowledgement; the API enforces the role, the eligibility and writes the audit record. */
export async function setDiscoveryParticipationAction(_previous: DiscoveryFormState, form: FormData): Promise<DiscoveryFormState> {
  const optIn = form.get('intent') === 'opt_in';
  if (optIn && form.get('acknowledge') !== 'yes') return { error: 'acknowledge' };
  try {
    const business = await getActiveBusiness();
    if (!business) return { error: 'unavailable' };
    await apiFetch('/business-discovery/participation', {
      businessId: business.id, method: optIn ? 'PUT' : 'DELETE',
      ...(optIn ? { body: JSON.stringify({ acknowledgeDisclosure: true }) } : {}),
    });
    revalidatePath(BUSINESS_PAGE);
    return { ok: optIn ? 'opted_in' : 'withdrawn' };
  } catch (error) {
    rethrowControlFlow(error);
    if (error instanceof ApiError && error.code === 'DISCOVERY_NOT_ELIGIBLE') return { error: 'not_eligible' };
    return { error: 'unavailable' };
  }
}
