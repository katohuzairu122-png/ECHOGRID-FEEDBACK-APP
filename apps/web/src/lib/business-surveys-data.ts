import 'server-only';
import { redirect } from 'next/navigation';
import { getActiveBusiness } from '@/lib/business';
import { apiFetch } from '@/lib/api-client';
import { classifyReadFailure } from '@/lib/read-failure';
import type { SurveyLoad } from '@/lib/business-surveys-types';

/**
 * SURVEYS-FINAL-01: the one read path for the Surveys sections. The caller's own business only (the API scopes by it again), and a
 * failure is returned as `unavailable` or `forbidden`, never as an empty list or a zero.
 */
export async function loadBusinessSurveyData<T>(path: string): Promise<SurveyLoad<T>> {
  const business = await getActiveBusiness();
  if (!business) redirect('/dashboard');
  try {
    return { status: 'ready', data: await apiFetch<T>(path, { businessId: business.id, cache: 'no-store' }) };
  } catch (error) {
    const failure = classifyReadFailure(error);
    if (failure === 'login') redirect('/login');
    return { status: failure === 'forbidden' ? 'forbidden' : 'unavailable' };
  }
}

/** Only a real UUID may reach an API path. Anything else is treated as no selection. */
export function safeUuid(value: string | string[] | undefined): string | null {
  const v = Array.isArray(value) ? value[0] : value;
  return v && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v) ? v : null;
}
