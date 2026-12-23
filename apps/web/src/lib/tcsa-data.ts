import 'server-only';
import { redirect } from 'next/navigation';
import { apiFetch, ApiError } from '@/lib/api-client';
import { customerApiFetch } from '@/lib/customer-api-client';
import { getActiveBusiness } from '@/lib/business';
import { classifyReadFailure } from '@/lib/read-failure';
import { rethrowControlFlow } from '@/lib/rethrow-control-flow';
import type { TcsaLoad } from '@/lib/tcsa-types';

/** 404 is the API's generic answer while the feature control is off: shown as "not available yet", never as an empty list. */
export async function loadTcsaStaff<T>(path: string): Promise<TcsaLoad<T>> {
  const business = await getActiveBusiness();
  if (!business) redirect('/dashboard');
  try {
    return { status: 'ready', data: await apiFetch<T>(path, { businessId: business.id, cache: 'no-store' }) };
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return { status: 'off' };
    const failure = classifyReadFailure(error);
    if (failure === 'login') redirect('/login');
    return { status: failure === 'forbidden' ? 'forbidden' : 'unavailable' };
  }
}

export async function loadTcsaCustomer<T>(path: string): Promise<TcsaLoad<T>> {
  try {
    return { status: 'ready', data: await customerApiFetch<T>(path, { cache: 'no-store' }, '/loyalty/dashboard/offers') };
  } catch (error) {
    rethrowControlFlow(error);
    if (error instanceof ApiError && error.status === 404) return { status: 'off' };
    return { status: error instanceof ApiError && error.status === 403 ? 'forbidden' : 'unavailable' };
  }
}
